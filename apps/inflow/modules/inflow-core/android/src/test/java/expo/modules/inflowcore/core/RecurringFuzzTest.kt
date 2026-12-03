package expo.modules.inflowcore.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId

/** Wave 16: Recurring.detect on generated ledgers (monthly and weekly payees with jitter, noise, time zones with DST, names in any script). */
class RecurringFuzzTest {
  private val zones = listOf("Asia/Karachi", "UTC", "America/New_York", "Europe/London", "Pacific/Apia", "Australia/Lord_Howe", "Asia/Kathmandu").map(ZoneId::of)
  private val names = listOf("K-Electric", "k-electric", " K-Electric ", "Netflix", "علی خان", "علي خان", "Gym", "x", "  ", "", "Rent 🏠")
  private val day = 86_400_000L

  private data class Case(val payments: List<Payment>, val now: Long, val zone: ZoneId)

  private fun ledger(r: FuzzRng): Case {
    val now = 1_700_000_000_000L + r.long(400 * day)
    val payments = mutableListOf<Payment>()
    repeat(r.range(0, 6)) {
      val name = r.pick(names)
      val currency = if (r.chance(90)) "PKR" else "USD"
      val amount = when (r.int(4)) { 0 -> r.long(100); 1 -> Long.MAX_VALUE / 100 - 1; else -> 1000 + r.long(10_000_000) }
      val gap = if (r.chance(50)) 30 else 7
      var at = now - r.long(20 * day)
      repeat(r.range(1, 14)) {
        val jitter = r.range(-3, 3)
        val scale = 1.0 + (r.int(31) - 15) / 100.0
        payments += Payment(name, (amount * scale).toLong(), currency, at + r.long(day))
        if (r.chance(10)) payments += Payment(name, (amount * scale).toLong(), currency, at + r.long(2 * day))   // a split or repeated bill
        at -= (gap + jitter) * day
      }
    }
    repeat(r.range(0, 20)) { payments += Payment(r.pick(names), r.long(1_000_000) - 1000, "PKR", now - r.long(400 * day) + r.long(2 * day)) }
    return Case(payments.shuffled(java.util.Random(r.next())), now, r.pick(zones))
  }

  @Test fun everyRepeatKeepsItsInvariants() {
    val r = FuzzRng(16_701L)
    Fuzz.each("recurring", List(1500) { ledger(r) }, describe = { "${it.zone} ${it.now} ${it.payments}" }) { c ->
      val got = Recurring.detect(c.payments, c.now, c.zone)
      val today = Instant.ofEpochMilli(c.now).atZone(c.zone).toLocalDate()
      assertTrue(got.size <= Recurring.MAX_SHOWN)
      assertEquals("sorted by next, then name", got.sortedWith(compareBy({ it.next }, { it.name })), got)
      for (rep in got) {
        assertTrue("name '${rep.name}'", rep.name.isNotBlank() && rep.name == rep.name.trim())
        assertTrue("amount ${rep.amountMinor}", rep.amountMinor > 0)
        assertTrue("count ${rep.count}", rep.count >= Recurring.MIN_COUNT)
        assertTrue(rep.lastAt <= c.now)
        assertFalse("next ${rep.next} before today $today", rep.next.isBefore(today))
        val last: LocalDate = Instant.ofEpochMilli(rep.lastAt).atZone(c.zone).toLocalDate()
        if (rep.cadence == Cadence.MONTHLY) {
          assertTrue("day ${rep.day}", rep.day in 1..31)
          assertTrue("a full month after the last", !rep.next.isBefore(last.plusDays(25)))
        } else {
          assertTrue("weekday ${rep.day}", rep.day in 1..7)
          assertEquals(rep.day, rep.next.dayOfWeek.value)
          assertTrue("a full week after the last", !rep.next.isBefore(last.plusDays(5)))
        }
      }
      // The ledger's order never changes the answer. Ruling: two payees with the same next day and name (one in PKR, one in USD) keep
      // the ledger's order, which the SQL read fixes (oldest first), so only the set is compared.
      val byCurrency = compareBy<Repeat>({ it.next }, { it.name }, { it.currency })
      assertEquals(got.sortedWith(byCurrency), Recurring.detect(c.payments.reversed(), c.now, c.zone).sortedWith(byCurrency))
    }
  }
}
