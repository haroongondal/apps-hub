package expo.modules.haloengine.core

/** START: start now. WAIT: a start is already on its way. TELL: stay off and say so once. OFF: the person wants it off, say nothing. */
enum class ComebackStep { START, WAIT, TELL, OFF }

/** One end of Halo's process from the system's own record; byPerson when its reason was "user requested". */
data class ProcessEnd(val at: Long, val byPerson: Boolean)

/** What outlives the process about Halo running. Times are wall-clock ms, like the system's own exit records. */
data class RunState(
  /** Stop was pressed; holds until the person starts Halo or switches something on. */
  val stopped: Boolean = false,
  /** When the service last really ran. */
  val startedAt: Long = 0L,
  /** Starts made without the person, oldest first. */
  val tries: List<Long> = emptyList(),
  /** The "Halo has stopped" notice was shown since the last run. */
  val told: Boolean = false,
  /** When the person last switched Halo on: Start, "Turn on", a switch, a tile, or opening the app. */
  val personOnAt: Long = 0L,
  /** The person closed Halo since then. Kept here, because the system keeps only the newest ends. */
  val closed: Boolean = false,
)

/** Whether Halo may start again by itself after Android closed it. */
object Comeback {
  /** Android itself only slows restarts down and never stops them, so a Halo that is closed again and again needs its own end. */
  const val MAX_TRIES = 5
  const val WINDOW_MS = 60 * 60_000L
  /** A start that has not run after this long was refused without an error. */
  const val SETTLE_MS = 60_000L

  data class Verdict(val step: ComebackStep, val state: RunState)

  /** What to do and what to remember about it. */
  fun decide(wanted: Boolean, ends: List<ProcessEnd>, s: RunState, now: Long): Verdict {
    val seen = s.copy(closed = s.closed || closedByPerson(ends, s.personOnAt))
    val step = step(wanted, seen, now)
    return Verdict(step, if (step == ComebackStep.START) tried(seen, now) else seen)
  }

  /** One close by the person outweighs every other end since they last switched Halo on, whichever came last. */
  fun closedByPerson(ends: List<ProcessEnd>, personOnAt: Long): Boolean = ends.any { it.byPerson && it.at >= personOnAt }

  // Xiaomi's own clean-ups, by the words in the system's exit record. Seen on the phone: at lock with "user requested", from Recents with "other".
  private val CLEAN_UPS = listOf("LockScreenClean", "OneKeyClean")

  /** The clean-up that closed Halo, for the log; the rest of the record can name other apps. */
  fun cleanUp(description: String?): String? = CLEAN_UPS.firstOrNull { description?.contains(it) == true }

  /** "User requested" is also what the phone writes when it cleans up at lock, and that is not the person closing Halo. */
  fun closeWasByPerson(userRequested: Boolean, description: String?): Boolean = userRequested && cleanUp(description) == null

  fun byPerson(s: RunState, now: Long): RunState = RunState(startedAt = s.startedAt, personOnAt = now)

  private fun step(wanted: Boolean, s: RunState, now: Long): ComebackStep {
    if (!wanted || s.stopped) return ComebackStep.OFF
    if (s.closed) return ComebackStep.TELL
    val tries = recent(s.tries, now)
    val last = tries.lastOrNull()
    if (last != null && last > s.startedAt) return if (now - last < SETTLE_MS) ComebackStep.WAIT else ComebackStep.TELL
    return if (tries.size < MAX_TRIES) ComebackStep.START else ComebackStep.TELL
  }

  fun tried(s: RunState, now: Long): RunState = s.copy(tries = recent(s.tries, now) + now)

  private fun recent(tries: List<Long>, now: Long) = tries.filter { now - it in 0 until WINDOW_MS }
}
