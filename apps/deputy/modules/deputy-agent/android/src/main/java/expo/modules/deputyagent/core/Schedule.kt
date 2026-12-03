package expo.modules.deputyagent.core

import java.time.DayOfWeek
import java.time.Instant
import java.time.LocalTime
import java.time.ZoneId
import java.time.ZonedDateTime
import java.time.format.DateTimeFormatter
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.long
import kotlinx.serialization.json.put

data class Schedule(
  val id: String,
  val name: String,
  val task: String,
  val hour: Int,
  val minute: Int,
  val days: Set<DayOfWeek>,
  val enabled: Boolean,
  val createdAt: Long,
) {
  init {
    require(name.isNotBlank() && name.length <= 60) { "Give the task a name of up to 60 characters." }
    require(task.isNotBlank()) { "Type what the task should do." }
    require(hour in 0..23 && minute in 0..59) { "Pick a time between 00:00 and 23:59." }
    require(days.isNotEmpty()) { "Pick at least one day." }
  }

  // DST: a skipped local time runs an hour later; a doubled one runs once, at the first, since the result is after `now`.
  fun nextRun(now: Instant, zone: ZoneId): Instant? {
    if (!enabled) return null
    val today = now.atZone(zone).toLocalDate()
    return (0..7L).asSequence().map(today::plusDays).filter { it.dayOfWeek in days }
      .map { ZonedDateTime.of(it, LocalTime.of(hour, minute), zone).toInstant() }
      .first { it > now }
  }

  /** Whether `at` is one of this task's run times in `zone`; a run queued before the time zone changed is not. */
  fun isRunTime(at: Instant, zone: ZoneId): Boolean = nextRun(at.minusMillis(1), zone) == at

  /** The run after the one due at `dueAt`: never that one again, even when the clock was set back while it waited. */
  fun nextAfter(dueAt: Instant, now: Instant, zone: ZoneId): Instant? = nextRun(maxOf(now, dueAt), zone)

  companion object {
    fun toJson(list: List<Schedule>): String = JsonArray(
      list.map { s ->
        buildJsonObject {
          put("id", s.id); put("name", s.name); put("task", s.task); put("hour", s.hour); put("minute", s.minute)
          put("days", JsonArray(s.days.sorted().map { JsonPrimitive(it.value) })); put("enabled", s.enabled); put("createdAt", s.createdAt)
        }
      },
    ).toString()

    fun fromJson(json: String): List<Schedule> = runCatching { Json.parseToJsonElement(json).jsonArray }.getOrNull().orEmpty().mapNotNull { e ->
      runCatching {
        val o = e.jsonObject
        Schedule(
          o["id"]!!.jsonPrimitive.content, o["name"]!!.jsonPrimitive.content, o["task"]!!.jsonPrimitive.content,
          o["hour"]!!.jsonPrimitive.int, o["minute"]!!.jsonPrimitive.int,
          o["days"]!!.jsonArray.map { DayOfWeek.of(it.jsonPrimitive.int) }.toSet(),
          o["enabled"]!!.jsonPrimitive.boolean, o["createdAt"]!!.jsonPrimitive.long,
        )
      }.getOrNull()
    }
  }
}

enum class Outcome { RUNNING, WAITING, FINISHED, STOPPED, FAILED, SKIPPED;

  companion object {
    fun of(status: RunStatus) = when (status) {
      RunStatus.DONE -> FINISHED
      RunStatus.STOPPED, RunStatus.DECLINED, RunStatus.CAPPED -> STOPPED
      RunStatus.FAILED, RunStatus.INTERRUPTED -> FAILED
    }
  }
}

data class ScheduleRun(val at: Long, val outcome: Outcome, val summary: String, val runId: String?)

object ScheduledRun {
  /**
   * Owner decision 2026-12-03: false. A repeating task that reads like a payment never starts on its schedule: that time is
   * skipped with the "Run now" notification, and it runs only from the owner's Run now tap, through the unchanged gate.
   */
  const val PAYMENTS_ALLOWED = false

  const val LATE_MS = 30 * 60_000L

  const val CANT_START = "Deputy couldn't start this task."
  const val NO_PAYMENTS = "This task reads like a payment, so Deputy didn't start it by itself. Tap Run now to start it; Deputy still asks you before it pays."
  /** The Repeating tab's one sentence when the owner saves a task that reads like a payment. */
  const val PAYMENT_NOTICE = "This task reads like a payment, so Deputy won't start it by itself: at its time you get a notification, and it runs only when you tap Run now."
  private val MONEY = Regex("\\b(pay|pays|paying|payment|payments|transfer|send money|buy|purchase|order|checkout|recharge|top up)\\b", RegexOption.IGNORE_CASE)
  private val HHMM = DateTimeFormatter.ofPattern("HH:mm")

  fun readsLikePayment(task: String): Boolean = MONEY.containsMatchIn(task) || PaymentGate.readsLikePayment(task)

  /** Why a scheduled start of [task] is skipped, or null when it may start by itself. The owner's Run now tap never asks this. */
  fun paymentRefusal(task: String, allowed: Boolean = PAYMENTS_ALLOWED): String? =
    if (allowed || !readsLikePayment(task)) null else NO_PAYMENTS

  /** What the Repeating tab says after a save: null unless [task] reads like a payment and so will not start by itself. */
  fun paymentNotice(task: String, allowed: Boolean = PAYMENTS_ALLOWED): String? = paymentRefusal(task, allowed)?.let { PAYMENT_NOTICE }

  fun blocker(serviceOn: Boolean, keySet: Boolean, busy: Boolean, unlocked: Boolean): String? = when {
    !serviceOn -> "The Deputy accessibility service was off. Open Deputy and turn it on in Setup."
    !keySet -> "No API key was saved. Open Deputy and add one in Settings."
    busy -> "Deputy was busy with another task, so it didn't start this one."
    !unlocked -> "Your phone was locked. Unlock it and tap Run now."
    else -> null
  }

  fun begin(
    s: Schedule,
    dueAt: Long,
    now: Long,
    zone: ZoneId,
    blocker: String?,
    allowPayments: Boolean = PAYMENTS_ALLOWED,
    /** True only for the owner's Run now tap: a payment-like task may start then, and still meets the gate at every pay step. */
    byOwner: Boolean = false,
    start: (task: String, apps: Set<String>?, untrusted: List<String>) -> String,
  ): Begin {
    if (now - dueAt > LATE_MS) {
      return Begin.Failed("Your phone was off or asleep at ${HHMM.format(Instant.ofEpochMilli(dueAt).atZone(zone))}, so Deputy skipped this one.")
    }
    if (!byOwner) paymentRefusal(s.task, allowPayments)?.let { return Begin.Failed(it) }
    blocker?.let { return Begin.Failed(it) }
    return try {
      Begin.Started(start(s.task, null, emptyList()))
    } catch (e: Exception) {
      Begin.Failed(e.message ?: CANT_START)
    }
  }
}
