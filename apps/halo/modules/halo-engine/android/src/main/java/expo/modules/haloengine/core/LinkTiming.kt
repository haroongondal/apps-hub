package expo.modules.haloengine.core

/** When to re-read the shares: a CHANGED ping reads 5 s after the first ping of a burst, an app open at once; never two reads within a minute. Monotonic clock. */
class RereadGate {
  private var lastReadAt: Long? = null
  private var pendingAt: Long? = null

  fun onPing(now: Long): Long? = request(now + SETTLE_MS)

  fun onOpen(now: Long): Long? = request(now)

  fun onStale(now: Long): Long? = if (lastReadAt.let { it == null || now - it >= STALE_MS }) request(now) else null

  fun onRead(now: Long) {
    lastReadAt = now
    pendingAt = null
  }

  // The posted read was removed (switches off, service stopped), so a request must be allowed again.
  fun cancel() {
    pendingAt = null
  }

  private fun request(at: Long): Long? {
    if (pendingAt != null) return null
    val due = lastReadAt?.let { maxOf(at, it + MIN_GAP_MS) } ?: at
    pendingAt = due
    return due
  }

  companion object {
    const val SETTLE_MS = 5_000L
    const val MIN_GAP_MS = 60_000L
    const val STALE_MS = 15 * 60_000L
  }
}

/** The one posted re-read. `cancel` takes the posted read off the clock and frees the gate, so a stopped service or all-off switches never leave a request that blocks the next one. */
class RereadSlot(private val gate: RereadGate, private val postDelayed: (Long) -> Unit, private val remove: () -> Unit, private val clock: () -> Long) {
  fun ping() = schedule(gate.onPing(clock()))

  fun opened() = schedule(gate.onOpen(clock()))

  fun stale() = schedule(gate.onStale(clock()))

  fun cancel() {
    remove()
    gate.cancel()
  }

  private fun schedule(at: Long?) {
    at ?: return
    remove()
    postDelayed(maxOf(0L, at - clock()))
  }
}

enum class PulseKind { SHIELD, WAITING }

data class PulseState(val lastShield: Long? = null, val lastWaiting: Long? = null)

data class PulseStep(val show: PulseKind?, val state: PulseState, val nextAt: Long?)

object LinkPulse {
  const val SHIELD_EVERY_MS = 5 * 60_000L
  const val WAITING_EVERY_MS = 10 * 60_000L
  const val BUMPED_MS = 10_000L

  // One pulse per step, the red one first; a pulse that turns false and true again starts over, so it shows at once.
  // A last time after now means the wall clock was set back; it starts over too, instead of waiting for the clock to catch up.
  fun step(prev: PulseState, shield: Boolean, waiting: Boolean, quiet: Boolean, now: Long): PulseStep {
    var ls = if (shield) prev.lastShield?.takeIf { it <= now } else null
    var lw = if (waiting) prev.lastWaiting?.takeIf { it <= now } else null
    val shieldDue = shield && (ls == null || now - ls >= SHIELD_EVERY_MS)
    val waitingDue = waiting && (lw == null || now - lw >= WAITING_EVERY_MS)
    val show = when {
      quiet -> null
      shieldDue -> PulseKind.SHIELD
      waitingDue -> PulseKind.WAITING
      else -> null
    }
    if (show == PulseKind.SHIELD) ls = now
    if (show == PulseKind.WAITING) lw = now
    // A pulse that was due but held back (dark screen or quiet hours) is checked again a whole period from now: its old
    // time plus the period is already past, and the caller would run the step again at once, over and over.
    val nextShield = if (!shield) null else (if (shieldDue && show == null) now else ls ?: now) + SHIELD_EVERY_MS
    val nextWaiting = when {
      !waiting -> null
      waitingDue && show == PulseKind.SHIELD -> now + BUMPED_MS
      else -> (if (waitingDue && show == null) now else lw ?: now) + WAITING_EVERY_MS
    }
    return PulseStep(show, PulseState(ls, lw), listOfNotNull(nextShield, nextWaiting).minOrNull())
  }
}
