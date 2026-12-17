package expo.modules.inflowcore.core

import java.time.Instant
import java.time.LocalDate
import java.time.YearMonth
import java.time.ZoneId
import java.time.temporal.ChronoUnit
import java.time.temporal.TemporalAdjusters

/** One money-out payment to a person or shop: the shown name (clean name, else the bank's text), own transfers already left out. */
data class Payment(val name: String, val amountMinor: Long, val currency: String, val at: Long)

enum class Cadence { MONTHLY, WEEKLY }

/**
 * A payee the owner paid at a regular interval. `day` is the usual day of the month (1..31) for MONTHLY, or the ISO day of the
 * week (1 = Monday) for WEEKLY. `next` is only a guess ("likely"), never a bill: nothing is suggested, notified or sent from it.
 */
data class Repeat(
  val name: String, val currency: String, val cadence: Cadence, val amountMinor: Long, val day: Int, val next: LocalDate,
  val count: Int, val lastAt: Long,
)

/**
 * F18: recurring bills and subscriptions, read only from the ledger on the phone. A payee repeats when at least 3 payments in a row
 * (newest backwards) have the same name and currency, amounts within 15% of the payee's usual amount, and gaps of about a month
 * (25 to 35 days) or about a week (5 to 9 days). Payments 2 days or less apart count once (a split or repeated bill payment).
 * A payee whose last payment is well past its next interval has stopped and is not listed. `next` is a full gap after the last payment
 * and never before today.
 */
object Recurring {
  const val MIN_COUNT = 3
  const val LOOKBACK_DAYS = 400L
  const val MAX_SHOWN = 20
  private const val TOLERANCE = 0.15
  private const val SAME_BILL_DAYS = 2L
  private const val STALE_GRACE_DAYS = 10L
  private val MONTHLY_GAP = 25L..35L
  private val WEEKLY_GAP = 5L..9L
  private val SPACES = Regex("\\s+")

  /** The name a payee is grouped by: the search form (Urdu and Arabic letters folded, lowercase) with spaces collapsed. */
  fun key(name: String): String = SearchText.normalize(name).replace(SPACES, " ").trim()

  fun detect(payments: List<Payment>, now: Long, zone: ZoneId): List<Repeat> {
    val today = date(now, zone)
    return payments
      .filter { it.amountMinor > 0 && key(it.name).isNotEmpty() && it.at <= now }
      .groupBy { key(it.name) to it.currency }
      .values
      .mapNotNull { group -> one(group.sortedWith(compareBy({ it.at }, { it.amountMinor })), today, zone) }
      .sortedWith(compareBy({ it.next }, { it.name }))
      .take(MAX_SHOWN)
  }

  private fun one(group: List<Payment>, today: LocalDate, zone: ZoneId): Repeat? {
    if (group.size < MIN_COUNT) return null
    val usual = median(group.map { it.amountMinor })
    val similar = group.filter { similar(it.amountMinor, usual) }
    if (similar.size < MIN_COUNT) return null
    // Weekly first: a weekly payee never looks monthly, because a 7-day gap breaks a monthly run.
    val (cadence, run) = listOf(Cadence.WEEKLY to WEEKLY_GAP, Cadence.MONTHLY to MONTHLY_GAP)
      .map { (c, gap) -> c to run(similar, gap, zone) }
      .firstOrNull { it.second.size >= MIN_COUNT } ?: return null
    val gap = if (cadence == Cadence.WEEKLY) WEEKLY_GAP else MONTHLY_GAP
    val last = run.first()
    val lastDay = date(last.at, zone)
    if (ChronoUnit.DAYS.between(lastDay, today) > gap.last + STALE_GRACE_DAYS) return null
    val amount = median(run.map { it.amountMinor })
    if (run.any { !similar(it.amountMinor, amount) }) return null
    val days = run.map { date(it.at, zone) }
    // The next usual day that is a full gap after the last payment (a rent paid a day early is not due again tomorrow) and not before today.
    fun fits(next: LocalDate) = ChronoUnit.DAYS.between(lastDay, next) >= gap.first && !next.isBefore(today)
    val (day, next) = if (cadence == Cadence.MONTHLY) {
      val d = dayOfMonth(days.map { it.dayOfMonth })
      d to (0L..24L).map { k -> YearMonth.from(lastDay).plusMonths(k).let { m -> m.atDay(minOf(d, m.lengthOfMonth())) } }.first(::fits)
    } else {
      val d = days.groupingBy { it.dayOfWeek }.eachCount().let { counts -> counts.entries.maxWithOrNull(compareBy({ it.value }, { if (it.key == lastDay.dayOfWeek) 1 else 0 }))!!.key }
      d.value to (0L..104L).map { k -> lastDay.plusDays(1).with(TemporalAdjusters.nextOrSame(d)).plusWeeks(k) }.first(::fits)
    }
    return Repeat(group.last().name.trim(), last.currency, cadence, amount, day, next, run.size, last.at)
  }

  /** Newest backwards while the gaps fit; payments 2 days or less apart count once, and a gap that is too short or too long ends the run. */
  private fun run(payments: List<Payment>, gap: LongRange, zone: ZoneId): List<Payment> {
    val newestFirst = payments.asReversed()
    val run = mutableListOf(newestFirst.first())
    for (p in newestFirst.drop(1)) {
      val days = ChronoUnit.DAYS.between(date(p.at, zone), date(run.last().at, zone))
      when {
        days <= SAME_BILL_DAYS -> continue
        days in gap -> run += p
        else -> break
      }
    }
    return run
  }

  private fun similar(amount: Long, usual: Long) = Math.abs(amount - usual) <= usual * TOLERANCE

  private fun median(values: List<Long>): Long {
    val s = values.sorted()
    return if (s.size % 2 == 1) s[s.size / 2] else (s[s.size / 2 - 1] + s[s.size / 2]) / 2
  }

  /** The middle day of the month, reading the 30th, 31st, 1st and 2nd as neighbours when the days straddle a month end. */
  private fun dayOfMonth(days: List<Int>): Int {
    if (days.max() - days.min() <= 15) return median(days.map { it.toLong() }).toInt()
    val m = median(days.map { (if (it <= 15) it + 31 else it).toLong() }).toInt()
    return if (m > 31) m - 31 else m
  }

  private fun date(at: Long, zone: ZoneId): LocalDate = Instant.ofEpochMilli(at).atZone(zone).toLocalDate()
}
