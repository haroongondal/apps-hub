package expo.modules.deputyagent.core

sealed interface PingDecision {
  /** A send is already planned: this change is covered by it. */
  data object None : PingDecision

  data object SendNow : PingDecision

  data class SendAt(val at: Long) : PingDecision
}

/**
 * At most one ping per [WINDOW_MS]. A change inside the window is not lost: the first one asks for one trailing ping at the end of the window,
 * and the changes after it are covered by that one. [now] must be a clock that does not jump (SystemClock.elapsedRealtime).
 * Same limiter as Inflow's.
 */
class ChangedPing {
  private var planned: Long? = null   // the time of the last ping sent or planned

  @Synchronized
  fun request(now: Long): PingDecision {
    val last = planned
    if (last == null || last > now + WINDOW_MS || now >= last + WINDOW_MS) {   // never pinged, the clock went back, or the window is over
      planned = now
      return PingDecision.SendNow
    }
    if (last > now) return PingDecision.None
    planned = last + WINDOW_MS
    return PingDecision.SendAt(last + WINDOW_MS)
  }

  companion object {
    const val WINDOW_MS = 60_000L
  }
}

/** How the ping leaves the app: asked first whether the receiver is the real sibling, then sent. Only the action and the package pass through, so there is no way to attach data. */
interface PingTransport {
  fun trusted(action: String, pkg: String): Boolean

  fun send(action: String, pkg: String)
}

/**
 * The data-free "something changed" to Halo when a gate opens or closes. Sends only while the `waiting` share is on (the owner's switch),
 * at most once a minute, and only after the receiver passed the trust check; otherwise nothing is sent and there is no fallback.
 */
class GatePing(
  private val shareOn: () -> Boolean,
  private val transport: PingTransport,
  private val clock: () -> Long,
  private val later: (delayMs: Long, task: () -> Unit) -> Unit,
  private val limiter: ChangedPing = ChangedPing(),
) {
  /** Returns what was decided, so a test can see it; a switch that is off never reaches the limiter. */
  fun changed(): PingDecision? {
    if (!runCatching(shareOn).getOrDefault(false)) return null
    val now = clock()
    val decision = limiter.request(now)
    val delay = when (decision) {
      PingDecision.None -> return decision
      PingDecision.SendNow -> 0L
      is PingDecision.SendAt -> decision.at - now
    }
    later(delay) { runCatching { send() } }
    return decision
  }

  /** False (nothing sent) when the switch went off meanwhile or Halo is missing or not the app signed with our key. */
  fun send(): Boolean {
    if (!runCatching(shareOn).getOrDefault(false)) return false
    if (!transport.trusted(ACTION, TARGET)) return false
    transport.send(ACTION, TARGET)
    return true
  }

  companion object {
    const val ACTION = "com.haroon.autopilot.CHANGED"
    const val TARGET = "com.haroon.halo"
  }
}
