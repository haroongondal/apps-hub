package expo.modules.inflowcore.core

import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class RecurringTest {
  private val karachi = ZoneId.of("Asia/Karachi")
  private fun at(local: String) = Instant.parse("${local}Z").toEpochMilli() - 5 * 3_600_000L
  private val now = at("2026-12-02T10:00:00")
  private fun pay(name: String, rupees: Long, local: String, currency: String = "PKR") = Payment(name, rupees * 100, currency, at(local))
  private fun detect(vararg p: Payment) = Recurring.detect(p.toList(), now, karachi)

  @Test fun aMonthlyBillIsFoundWithItsUsualDayAmountAndNextDate() {
    val r = detect(
      pay("K-Electric", 7_950, "2026-08-12T09:00:00"),
      pay("K-Electric", 8_400, "2026-09-11T09:00:00"),
      pay("K-Electric", 7_700, "2026-10-13T09:00:00"),
      pay("K-Electric", 8_050, "2026-11-12T09:00:00"),
    ).single()
    assertEquals("K-Electric", r.name)
    assertEquals(Cadence.MONTHLY, r.cadence)
    assertEquals(12, r.day)
    assertEquals(800_000L, r.amountMinor)   // the median of 7,950 / 8,400 / 7,700 / 8,050 (between 7,950 and 8,050)
    assertEquals(LocalDate.of(2026, 12, 12), r.next)
    assertEquals(4, r.count)
    assertEquals("PKR", r.currency)
  }

  @Test fun twoPaymentsAreNotEnough() {
    assertTrue(detect(pay("Netflix", 1_100, "2026-10-05T09:00:00"), pay("Netflix", 1_100, "2026-11-05T09:00:00")).isEmpty())
  }

  @Test fun amountsOutsideFifteenPercentAreLeftOut() {
    // 3 payments but one is 40% higher: only two similar ones remain, so no repeat.
    assertTrue(detect(pay("Daraz", 2_000, "2026-09-05T09:00:00"), pay("Daraz", 2_800, "2026-10-05T09:00:00"), pay("Daraz", 2_000, "2026-11-05T09:00:00")).isEmpty())
    // A one-off big payment to a monthly payee does not hide the monthly ones.
    val r = detect(
      pay("PTCL", 3_000, "2026-08-20T09:00:00"), pay("PTCL", 3_100, "2026-09-20T09:00:00"),
      pay("PTCL", 15_000, "2026-10-02T09:00:00"), pay("PTCL", 2_950, "2026-10-20T09:00:00"), pay("PTCL", 3_050, "2026-11-19T09:00:00"),
    )
    assertEquals(4, r.single().count)
  }

  @Test fun irregularGapsAreNotARepeat() {
    assertTrue(detect(pay("Imtiaz", 5_000, "2026-08-01T09:00:00"), pay("Imtiaz", 5_000, "2026-08-19T09:00:00"), pay("Imtiaz", 5_000, "2026-10-30T09:00:00"), pay("Imtiaz", 5_000, "2026-11-14T09:00:00")).isEmpty())
  }

  @Test fun aWeeklyPaymentIsWeeklyNotMonthly() {
    val r = detect(
      pay("Maid", 1_500, "2026-11-09T18:00:00"),   // Mondays
      pay("Maid", 1_500, "2026-11-16T18:00:00"),
      pay("Maid", 1_500, "2026-11-23T18:00:00"),
      pay("Maid", 1_500, "2026-11-30T18:00:00"),
    ).single()
    assertEquals(Cadence.WEEKLY, r.cadence)
    assertEquals(1, r.day)   // Monday
    assertEquals(LocalDate.of(2026, 12, 7), r.next)
  }

  @Test fun urduNamesWithArabicOrPersianLettersAreOnePayee() {
    // "علی" written with Arabic yeh and with Farsi yeh, one with a harakat and a different spacing: the same person.
    val r = detect(
      pay("علي  کریانہ", 4_000, "2026-09-03T09:00:00"),
      pay("علی کریانہ", 4_200, "2026-10-03T09:00:00"),
      pay("عَلی كریانہ", 3_900, "2026-11-02T09:00:00"),
    ).single()
    assertEquals("عَلی كریانہ", r.name)   // the newest spelling is shown
    assertEquals(400_000L, r.amountMinor)
    assertEquals(3, r.day)
  }

  @Test fun currenciesAreKeptApart() {
    val p = listOf("2026-09-07T09:00:00", "2026-10-07T09:00:00", "2026-11-07T09:00:00")
    val r = detect(*p.map { pay("Spotify", 10, it, "USD") }.toTypedArray(), pay("Spotify", 999, "2026-10-20T09:00:00"))
    assertEquals("USD", r.single().currency)
    assertEquals(1_000L, r.single().amountMinor)
  }

  @Test fun aStoppedPayeeIsNotListed() {
    assertTrue(detect(pay("Gym", 6_000, "2026-06-01T09:00:00"), pay("Gym", 6_000, "2026-07-01T09:00:00"), pay("Gym", 6_000, "2026-08-01T09:00:00")).isEmpty())
  }

  @Test fun aSplitPaymentOnTheSameDayCountsOnce() {
    val r = detect(
      pay("SSGC", 2_500, "2026-09-15T09:00:00"), pay("SSGC", 2_500, "2026-09-15T10:00:00"),
      pay("SSGC", 2_400, "2026-10-15T09:00:00"), pay("SSGC", 2_600, "2026-11-14T09:00:00"),
    ).single()
    assertEquals(3, r.count)
  }

  @Test fun theUsualDayStraddlesAMonthEnd() {
    val r = detect(pay("Rent", 60_000, "2026-08-31T09:00:00"), pay("Rent", 60_000, "2026-10-01T09:00:00"), pay("Rent", 60_000, "2026-10-31T09:00:00"), pay("Rent", 60_000, "2026-11-30T09:00:00")).single()
    assertEquals(31, r.day)
    assertEquals(LocalDate.of(2026, 12, 31), r.next)
    // A short month clamps the next date to its last day.
    val feb = Recurring.detect(listOf(pay("Rent", 60_000, "2026-10-31T09:00:00"), pay("Rent", 60_000, "2026-11-30T09:00:00"), pay("Rent", 60_000, "2026-12-31T09:00:00"), pay("Rent", 60_000, "2027-01-31T09:00:00")), at("2027-02-02T10:00:00"), karachi).single()
    assertEquals(LocalDate.of(2027, 2, 28), feb.next)
  }

  @Test fun theOldestRegularRunIsCutAtTheFirstBreak() {
    // Paid irregularly long ago, then monthly for the last three months: still a repeat, counted from the regular run.
    val r = detect(
      pay("Jazz", 1_000, "2026-03-01T09:00:00"), pay("Jazz", 1_000, "2026-03-04T09:00:00"), pay("Jazz", 1_000, "2026-06-25T09:00:00"),
      pay("Jazz", 1_000, "2026-09-25T09:00:00"), pay("Jazz", 1_000, "2026-10-25T09:00:00"), pay("Jazz", 1_000, "2026-11-25T09:00:00"),
    ).single()
    assertEquals(3, r.count)
  }

  @Test fun blankNamesAndFuturePaymentsAreIgnoredAndTheListIsSortedByNextDate() {
    val dates = listOf("2026-09-%s", "2026-10-%s", "2026-11-%s")
    val a = dates.map { pay("B payee", 500, "${it.format("20")}T09:00:00") }
    val b = dates.map { pay("A payee", 500, "${it.format("05")}T09:00:00") }
    val blank = dates.map { pay("  ", 500, "${it.format("10")}T09:00:00") }
    val r = Recurring.detect(a + b + blank + pay("B payee", 500, "2027-01-01T09:00:00"), now, karachi)
    assertEquals(listOf("A payee", "B payee"), r.map { it.name })
  }

  @Test fun aRentPaidADayEarlyIsNotDueAgainTheNextDay() {
    val r = Recurring.detect(
      listOf(pay("Rent", 60_000, "2026-08-01T09:00:00"), pay("Rent", 60_000, "2026-09-02T09:00:00"), pay("Rent", 60_000, "2026-10-01T09:00:00"), pay("Rent", 60_000, "2026-10-31T09:00:00")),
      at("2026-10-31T20:00:00"), karachi,
    ).single()
    assertEquals(1, r.day)
    assertEquals(LocalDate.of(2026, 12, 1), r.next)
  }

  @Test fun aWeeklyPaymentMadeADayEarlyIsNextDueAboutAWeekOn() {
    val r = Recurring.detect(
      listOf(pay("Maid", 3_000, "2026-11-03T09:00:00"), pay("Maid", 3_000, "2026-11-10T09:00:00"), pay("Maid", 3_000, "2026-11-17T09:00:00"), pay("Maid", 3_000, "2026-11-23T09:00:00")),
      at("2026-11-23T20:00:00"), karachi,
    ).single()
    assertEquals(2, r.day)   // Tuesday
    assertEquals(LocalDate.of(2026, 12, 1), r.next)
  }

  @Test fun aLatePayeeIsStillListedButItsNextDateIsNeverInThePast() {
    // Paid on the 5th; the December payment has not come by the 17th (still inside the grace).
    val r = Recurring.detect(
      listOf(pay("Netflix", 1_500, "2026-09-05T09:00:00"), pay("Netflix", 1_500, "2026-10-05T09:00:00"), pay("Netflix", 1_500, "2026-11-05T09:00:00")),
      at("2026-12-17T10:00:00"), karachi,
    ).single()
    assertEquals(LocalDate.of(2027, 1, 5), r.next)
    val today = Recurring.detect(
      listOf(pay("Netflix", 1_500, "2026-09-05T09:00:00"), pay("Netflix", 1_500, "2026-10-05T09:00:00"), pay("Netflix", 1_500, "2026-11-05T09:00:00")),
      at("2026-12-05T10:00:00"), karachi,
    ).single()
    assertEquals(LocalDate.of(2026, 12, 5), today.next)
  }
}
