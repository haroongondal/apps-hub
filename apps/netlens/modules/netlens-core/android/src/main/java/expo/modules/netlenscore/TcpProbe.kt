package expo.modules.netlenscore

import java.net.BindException
import java.net.ConnectException
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.NoRouteToHostException
import java.net.PortUnreachableException
import java.net.Socket
import java.net.SocketTimeoutException
import java.io.IOException

/**
 * Outcomes of a single TCP probe. `REFUSED` is the hard-rule live signal:
 * a connect refused means the remote TCP stack actively emitted a TCP RST.
 */
enum class ProbeOutcome { OPEN, REFUSED, TIMEOUT, UNREACHABLE }

/** Result of oneTcp connect attempt against (ip, port). */
data class TcpProbeResult(val outcome: ProbeOutcome, val elapsedMs: Long?, val port: Int)

/**
 * Pure-JVM TCP probe + classifier (no Android dependencies so it can run as
 * a Gradle JVM unit test).
 *
 * HARD RULE (netlens/SPEC §3.2, AGENTS.md #2):
 *  - connect() success                    → OPEN (reachable, RTT measured)
 *  - ConnectException saying ECONNREFUSED → REFUSED (reachable, RTT measured); Java also raises ENETUNREACH and
 *    other errnos as ConnectException, so the class alone is no reset
 *  - any other ConnectException           → UNREACHABLE (offline)
 *  - SocketTimeoutException (ETIMEDOUT)   → TIMEOUT (offline)
 *  - NoRouteToHostException / PortUnreachableException / BindException-family
 *    (EHOSTUNREACH, ENETUNREACH…)         → UNREACHABLE (offline)
 */
object TcpProbe {

  /** Default hard-rule probe ports (netlens SPEC §3.2). */
  val DEFAULT_PORTS: List<Int> = listOf(80, 443, 22, 445, 5353, 8080, 62078)

  /** startTcpScan's per-probe timeout: missing means 350 ms, anything else is clamped to 50..2000 ms (same in Swift). */
  const val DEFAULT_TIMEOUT_MS = 350
  const val MIN_TIMEOUT_MS = 50
  const val MAX_TIMEOUT_MS = 2000

  fun sweepTimeoutMs(requested: Int?): Int =
    requested?.coerceIn(MIN_TIMEOUT_MS, MAX_TIMEOUT_MS) ?: DEFAULT_TIMEOUT_MS

  fun connect(ip: String, port: Int, timeoutMs: Int, newSocket: () -> Socket = { Socket() }): TcpProbeResult {
    val startedAt = System.nanoTime()
    var socket: Socket? = null
    return try {
      socket = newSocket()
      socket.connect(InetSocketAddress(ip, port), timeoutMs)
      TcpProbeResult(ProbeOutcome.OPEN, elapsedMs(startedAt), port)
    } catch (error: IOException) {
      when (error) {
        // TCP RST ⇒ host alive — this is the 2nd hard OS constraint.
        is ConnectException ->
          if (isReset(error)) TcpProbeResult(ProbeOutcome.REFUSED, elapsedMs(startedAt), port)
          else TcpProbeResult(ProbeOutcome.UNREACHABLE, null, port)
        is SocketTimeoutException -> TcpProbeResult(ProbeOutcome.TIMEOUT, null, port)
        is NoRouteToHostException -> TcpProbeResult(ProbeOutcome.UNREACHABLE, null, port)
        is PortUnreachableException -> TcpProbeResult(ProbeOutcome.UNREACHABLE, null, port)
        is BindException -> TcpProbeResult(ProbeOutcome.UNREACHABLE, null, port)
        else -> TcpProbeResult(ProbeOutcome.UNREACHABLE, null, port)
      }
    } finally {
      runCatching { socket?.close() }
    }
  }

  /** True only when the error or a cause names ECONNREFUSED: the JDK says "Connection refused", Android adds the errno name. */
  fun isReset(error: Throwable): Boolean =
    generateSequence(error) { it.cause.takeIf { c -> c !== it } }.take(8).any { e ->
      val m = e.message.orEmpty()
      m.contains("ECONNREFUSED") || m.contains("Connection refused", ignoreCase = true)
    }

  fun isReachable(outcome: ProbeOutcome): Boolean =
    outcome == ProbeOutcome.OPEN || outcome == ProbeOutcome.REFUSED

  private fun elapsedMs(startedAtNs: Long): Long =
    (System.nanoTime() - startedAtNs) / 1_000_000L
}
