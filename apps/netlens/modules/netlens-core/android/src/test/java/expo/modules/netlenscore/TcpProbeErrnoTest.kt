package expo.modules.netlenscore

import java.io.IOException
import java.net.ConnectException
import java.net.Socket
import java.net.SocketAddress
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test

/**
 * Hard rule 2 without the network: only a reset (ECONNREFUSED) is alive. Java and Android raise other errnos as a
 * ConnectException too, so the class alone is not the verdict. Messages are the JDK's and Android libcore's.
 */
class TcpProbeErrnoTest {
  private class Errno(message: String) : Exception(message)

  private fun failing(error: IOException): () -> Socket = {
    object : Socket() {
      override fun connect(endpoint: SocketAddress?, timeout: Int) = throw error
    }
  }

  private fun probe(error: IOException) = TcpProbe.connect("192.168.1.20", 80, 350, failing(error))

  @Test fun aResetIsAliveWithItsRtt() {
    val cases = listOf(
      ConnectException("Connection refused"),
      ConnectException("failed to connect to /192.168.1.20 (port 80) from /192.168.1.10 (port 40000) after 350ms: isConnected failed: ECONNREFUSED (Connection refused)"),
      ConnectException("failed to connect to /192.168.1.20 (port 80)").apply { initCause(Errno("connect failed: ECONNREFUSED (Connection refused)")) },
    )
    for (e in cases) {
      val r = probe(e)
      assertEquals(e.message, ProbeOutcome.REFUSED, r.outcome)
      assertNotNull(r.elapsedMs)
    }
  }

  @Test fun anUnreachableNetworkOrAnyOtherConnectFailureIsOffline() {
    val cases = listOf(
      ConnectException("Network is unreachable"),
      ConnectException("Network is unreachable (connect failed)"),
      ConnectException("failed to connect to /192.168.1.20 (port 80) from /:: (port 0) after 350ms: connect failed: ENETUNREACH (Network is unreachable)"),
      ConnectException("failed to connect to /192.168.1.20 (port 80)").apply { initCause(Errno("connect failed: ENETUNREACH (Network is unreachable)")) },
      ConnectException("Connection timed out"),
      ConnectException("failed to connect to /192.168.1.20 (port 80) after 350ms: isConnected failed: EHOSTUNREACH (No route to host)"),
      ConnectException(),
    )
    for (e in cases) {
      val r = probe(e)
      assertEquals(e.message, ProbeOutcome.UNREACHABLE, r.outcome)
      assertNull(r.elapsedMs)
    }
  }
}
