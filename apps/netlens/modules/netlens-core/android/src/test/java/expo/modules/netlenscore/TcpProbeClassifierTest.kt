package expo.modules.netlenscore

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeFalse
import org.junit.Test

/**
 * Gradle JVM acceptance test for the HARD OS RULE #2 (TCP RST = host alive):
 * a connection refused on loopback (no service listening) MUST be classified
 * REFUSED ⇒ reachable, with a measured RTT — never as offline.
 *
 * Uses only real java.net sockets: closed loopback ports are refused by the
 * local TCP stack (kernel RST) exactly like an RST responder on the LAN.
 */
class TcpProbeClassifierTest {

  @Test
  fun `connection refused on loopback classifies as REFUSED with measured RTT`() {
    val result = TcpProbe.connect("127.0.0.1", 9, 500) // discard port, closed on dev machines
    assertEquals(ProbeOutcome.REFUSED, result.outcome)
    assertEquals(9, result.port)
    assertNotNull(result.elapsedMs)
    assertTrue("RTT must be non-negative", (result.elapsedMs ?: -1L) >= 0L)
    assertTrue("REFUSED must count as reachable (hard rule #2)", TcpProbe.isReachable(result.outcome))
  }

  @Test
  fun `timeout verdict is offline`() {
    // TEST-NET-1 has no routable response in a sandboxed dev environment;
    // if the environment short-circuits to EHOSTUNREACH the assert shows it.
    val result = TcpProbe.connect("192.0.2.1", 80, 120)
    // Some sandboxes answer every address with a reset; the classifier itself is covered by the fake sockets below.
    assumeFalse("this network answers for TEST-NET-1, so it cannot show an offline verdict", TcpProbe.isReachable(result.outcome))
    assertFalse(TcpProbe.isReachable(result.outcome))
    assertTrue(
      "offline verdicts are TIMEOUT or UNREACHABLE",
      result.outcome == ProbeOutcome.TIMEOUT || result.outcome == ProbeOutcome.UNREACHABLE,
    )
    assertNull(result.elapsedMs)
  }

  @Test
  fun `default port set matches the hard rule list`() {
    assertEquals(
      listOf(80, 443, 22, 445, 5353, 8080, 62078),
      TcpProbe.DEFAULT_PORTS,
    )
  }

  @Test
  fun `open verdict is reachable when a local listener exists`() {
    val server = java.net.ServerSocket(0, 1, java.net.InetAddress.getByName("127.0.0.1"))
    try {
      val port = server.localPort
      val result = TcpProbe.connect("127.0.0.1", port, 500)
      assertEquals(ProbeOutcome.OPEN, result.outcome)
      assertTrue(TcpProbe.isReachable(result.outcome))
      assertNotNull(result.elapsedMs)
    } finally {
      runCatching { server.close() }
    }
  }

  @Test
  fun `sweep opens every probe socket through the given factory`() = kotlinx.coroutines.runBlocking {
    val made = java.util.concurrent.atomic.AtomicInteger()
    TcpSweepEngine(listOf("127.0.0.1"), ports = listOf(9), timeoutMs = 500, newSocket = {
      made.incrementAndGet()
      java.net.Socket()
    }) {}.run()
    assertEquals("probes must use the Wi-Fi-bound factory, not the default route", 1, made.get())
  }

  /** A socket whose connect fails the way the kernel would, without touching the network. */
  private fun failing(error: java.io.IOException): () -> java.net.Socket = {
    object : java.net.Socket() {
      override fun connect(endpoint: java.net.SocketAddress?, timeout: Int) = throw error
    }
  }

  @Test
  fun `a reset is alive with its RTT and only a timeout or no route is offline`() {
    val refused = TcpProbe.connect("192.168.1.20", 80, 350, failing(java.net.ConnectException("Connection refused")))
    assertEquals(ProbeOutcome.REFUSED, refused.outcome)
    assertTrue(TcpProbe.isReachable(refused.outcome))
    assertNotNull("a reset carries its RTT", refused.elapsedMs)
    val offline = mapOf(
      ProbeOutcome.TIMEOUT to java.net.SocketTimeoutException("connect timed out"),
      ProbeOutcome.UNREACHABLE to java.net.NoRouteToHostException("No route to host"),
    )
    for ((expected, error) in offline) {
      val r = TcpProbe.connect("192.168.1.20", 80, 350, failing(error))
      assertEquals(expected, r.outcome)
      assertFalse(TcpProbe.isReachable(r.outcome))
      assertNull("an offline verdict has no RTT", r.elapsedMs)
      assertFalse(HandshakeProbe.measure("192.168.1.20", 80, 350, failing(error)).isRttCarrier)
    }
    assertTrue(HandshakeProbe.measure("192.168.1.20", 80, 350, failing(java.net.ConnectException("Connection refused"))).isRttCarrier)
  }

  @Test
  fun `the sweep never runs more probes at once than its bound`() = kotlinx.coroutines.runBlocking {
    val hosts = (1..254).map { "192.168.1.$it" }
    for (bound in listOf(4, 64)) {
      val now = java.util.concurrent.atomic.AtomicInteger()
      val peak = java.util.concurrent.atomic.AtomicInteger()
      val slow: () -> java.net.Socket = {
        object : java.net.Socket() {
          override fun connect(endpoint: java.net.SocketAddress?, timeout: Int) {
            peak.accumulateAndGet(now.incrementAndGet(), ::maxOf)
            try { Thread.sleep(5) } finally { now.decrementAndGet() }
            throw java.net.SocketTimeoutException()
          }
        }
      }
      val stats = TcpSweepEngine(hosts, ports = listOf(80), timeoutMs = 350, maxConcurrency = bound, newSocket = slow) {}.run()
      assertEquals(254, stats.totalProbed)
      assertEquals("timeouts are never hosts", 0, stats.hostsFound)
      assertTrue("peak ${peak.get()} over $bound", peak.get() <= bound)
      if (bound == 4) assertEquals("the bound is reached, so the check is real", 4, peak.get())
    }
  }

  @Test
  fun `the sweep defaults are 64 at once, 350 ms and the hard rule ports, and it refuses more than a 24-bit window`() {
    val engine = TcpSweepEngine(listOf("192.168.1.1")) {}
    fun field(name: String): Any? = TcpSweepEngine::class.java.getDeclaredField(name).apply { isAccessible = true }.get(engine)
    assertEquals(64, field("maxConcurrency"))
    assertEquals(350, field("timeoutMs"))
    assertEquals(TcpProbe.DEFAULT_PORTS, field("ports"))
    val tooMany = runCatching { TcpSweepEngine((0..256).map { "10.0.${it / 256}.${it % 256}" }) {} }
    assertTrue("a list past 256 targets is refused", tooMany.isFailure)
  }
}
