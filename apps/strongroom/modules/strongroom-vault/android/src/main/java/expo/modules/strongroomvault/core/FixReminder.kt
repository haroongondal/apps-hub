package expo.modules.strongroomvault.core

import java.time.Instant
import java.time.LocalTime
import java.time.ZonedDateTime

/**
 * When to remind of the day's fixes. It is worked out while the vault is locked, so this is all it knows: the [minute] of the day the list was
 * last opened (as the clock showed it, so a new time zone can't move it into the night), the moment it was [last] opened or reminded of, and
 * whether [nothingLeft] is waiting to be fixed.
 */
data class FixReminder(val minute: Int, val last: Instant, val nothingLeft: Boolean = false) {
  /** [remind] now or not, the state to keep [after] it, and the [next] time to check (null: not until something changes). */
  class Check(val remind: Boolean, val after: FixReminder, val next: ZonedDateTime?)

  fun check(now: ZonedDateTime): Check {
    if (nothingLeft) return Check(false, this, null)
    // A phone whose battery ran out can start years back. A day reminded of is not forgotten for such a clock.
    if (now.toInstant() < FIRST_RELEASE) return Check(false, this, now.plusHours(1))
    // Later than now otherwise only when the clock was set back: kept as it is, it would silence the reminder until then.
    val state = if (last > now.toInstant()) copy(last = now.toInstant()) else this
    val at = state.target(now)
    if (at.isAfter(now)) return Check(false, state, at)
    val reminded = state.copy(last = now.toInstant())
    return Check(true, reminded, reminded.target(now))
  }

  /** The days with [nothing] left were not lost ones, so the reminder starts again the day after something is. */
  fun found(nothing: Boolean, now: ZonedDateTime) = copy(nothingLeft = nothing, last = if (nothingLeft && !nothing) now.toInstant() else last)

  // At most once on each date the phone shows. A late job still reminds that day, up to the night; after that the reminder comes first thing the
  // next morning, in place of that day's own.
  private fun target(now: ZonedDateTime): ZonedDateTime {
    val today = now.toLocalDate()
    val seen = last.atZone(now.zone).toLocalDate()
    val day = if (seen >= today || now.toLocalTime() >= NIGHT) today.plusDays(1) else today
    val lost = seen < day.minusDays(1)
    val time = if (lost) MORNING else LocalTime.ofSecondOfDay(minute * 60L).coerceIn(MORNING, LATEST)
    return day.atTime(time).atZone(now.zone)
  }

  companion object {
    private val MORNING = LocalTime.of(8, 0)
    private val NIGHT = LocalTime.of(22, 0)

    // Well before the night, so a job that is always an hour late still comes every day.
    private val LATEST = LocalTime.of(20, 30)
    private val FIRST_RELEASE = Instant.parse("2026-12-28T00:00:00Z")

    /** The list was opened at [now]: that is the day's reminder, and the time of the next ones. */
    fun opened(now: ZonedDateTime) = FixReminder(now.hour * 60 + now.minute, now.toInstant())
  }
}

/** A tap on the reminder: its list opens at the unlock that follows, not at one much later. [clock] counts milliseconds, sleep included. */
class ReminderTap(private val clock: () -> Long) {
  private var at: Long? = null

  @Synchronized fun note() {
    at = clock()
  }

  @Synchronized fun take(): Boolean = (at?.let { clock() - it < LAPSES_MS } ?: false).also { at = null }

  private companion object {
    const val LAPSES_MS = 5 * 60_000L
  }
}
