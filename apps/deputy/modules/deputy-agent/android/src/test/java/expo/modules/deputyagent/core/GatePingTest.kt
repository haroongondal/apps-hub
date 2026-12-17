package expo.modules.deputyagent.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class GatePingTest {
  private class Fake(var trusted: Boolean = true) : PingTransport {
    val sent = mutableListOf<Pair<String, String>>()
    var asked = 0
    override fun trusted(action: String, pkg: String): Boolean { asked++; return trusted }
    override fun send(action: String, pkg: String) { sent += action to pkg }
  }

  private var on = true
  private var now = 1_000L
  private val fake = Fake()
  private val queued = mutableListOf<Pair<Long, () -> Unit>>()
  private val ping = GatePing({ on }, fake, { now }, { d, t -> queued += d to t })

  private fun run() { queued.forEach { it.second() }; queued.clear() }

  @Test fun sendsOnlyToHaloWithTheActionAndNothingElse() {
    assertEquals(PingDecision.SendNow, ping.changed())
    run()
    assertEquals(listOf("com.haroon.autopilot.CHANGED" to "com.haroon.halo"), fake.sent)
  }

  @Test fun theSwitchOffMeansNoSendAndTheLimiterIsNotUsed() {
    on = false
    assertNull(ping.changed())
    assertTrue(queued.isEmpty())
    on = true
    assertEquals(PingDecision.SendNow, ping.changed()) // the off call did not use up the window
  }

  @Test fun theSwitchTurnedOffBeforeTheTrailingSendStopsIt() {
    ping.changed()
    on = false
    run()
    assertTrue(fake.sent.isEmpty())
    assertEquals(0, fake.asked)
  }

  @Test fun anUntrustedReceiverGetsNothing() {
    fake.trusted = false
    ping.changed()
    run()
    assertEquals(1, fake.asked)
    assertTrue(fake.sent.isEmpty())
    assertFalse(ping.send())
  }

  @Test fun atMostOneAMinuteWithOneTrailingPing() {
    assertEquals(PingDecision.SendNow, ping.changed())
    now += 10_000
    assertEquals(PingDecision.SendAt(61_000L), ping.changed())
    assertEquals(50_000L, queued.last().first)
    now += 5_000
    assertEquals(PingDecision.None, ping.changed())
    now += 120_000
    assertEquals(PingDecision.SendNow, ping.changed())
  }
}
