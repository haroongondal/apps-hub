package expo.modules.strongroomvault.core

import java.time.LocalDate
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Wave 7: the expiry index on unicode, calendar and malformed edges. */
class ExpiryIndexEdgeTest {
  private fun card(name: String, month: Int?, year: Int?) = Entry.Card(name, "Holder", "4111111111111111", month, year, "123", "note", 1)

  @Test fun aCappedNameNeverEndsInHalfAnEmoji() {
    // 59 letters then an emoji (two UTF-16 units): a plain take(60) keeps only the emoji's first half.
    val label = ExpiryIndex.build(mapOf("c" to card("a".repeat(59) + "💳 Visa", 1, 2030)), showNames = true).single().label
    assertFalse(label.isNotEmpty() && Character.isHighSurrogate(label.last()))
    assertEquals("a".repeat(59), label)
    assertTrue(label.length <= ExpiryIndex.MAX_LABEL)
  }

  @Test fun urduNamesStayHiddenUnlessNamesAreShown() {
    val entries = mapOf("c" to card("میرا کارڈ", 3, 2031), "p" to Entry.Pass("جم", "X1", PassFormat.QR, "", 2, LocalDate.of(2031, 1, 1)))
    assertEquals(listOf("Pass", "Card"), ExpiryIndex.build(entries, showNames = false).map { it.label })
    assertEquals(listOf("جم", "میرا کارڈ"), ExpiryIndex.build(entries, showNames = true).map { it.label })
    val hidden = String(ExpiryIndex.encode(ExpiryIndex.build(entries, showNames = false)), Charsets.UTF_8)
    for (secret in listOf("میرا", "جم", "4111", "123", "Holder", "note", "X1")) assertFalse(secret, hidden.contains(secret))
  }

  @Test fun monthEndsFollowTheCalendar() {
    assertEquals(LocalDate.of(2028, 2, 29), ExpiryIndex.endOfMonth(2, 2028))
    assertEquals(LocalDate.of(2027, 2, 28), ExpiryIndex.endOfMonth(2, 27))
    assertEquals(LocalDate.of(2099, 12, 31), ExpiryIndex.endOfMonth(12, 99))
    assertEquals(LocalDate.of(2000, 1, 31), ExpiryIndex.endOfMonth(1, 0))
    for ((m, y) in listOf(0 to 2030, 13 to 2030, -1 to 2030, 5 to 1999, 5 to 3000, 5 to -1, 5 to 100)) {
      assertNull("$m/$y", ExpiryIndex.endOfMonth(m, y))
    }
  }

  @Test fun daysLeftCountsAcrossMonthAndYearEnds() {
    val item = ExpiryItem("card", "Card", LocalDate.of(2027, 1, 31))
    assertEquals(0L, ExpiryIndex.row(item, LocalDate.of(2027, 1, 31))[3])
    assertEquals(1L, ExpiryIndex.row(item, LocalDate.of(2027, 1, 30))[3])
    assertEquals(-1L, ExpiryIndex.row(item, LocalDate.of(2027, 2, 1))[3])
    assertEquals(31L, ExpiryIndex.row(item, LocalDate.of(2026, 12, 31))[3])
  }

  @Test fun aDamagedIndexReadsAsEmpty() {
    for (text in listOf("", "{}", "[{\"kind\":\"card\"}]", "[{\"kind\":\"card\",\"label\":\"Card\",\"expiresOn\":\"2027-02-30\"}]", "[" .repeat(5000))) {
      assertEquals(text.take(20), emptyList<ExpiryItem>(), ExpiryIndex.decode(text.toByteArray()))
    }
    assertEquals(emptyList<ExpiryItem>(), ExpiryIndex.decode(null))
  }

  @Test fun encodeAndDecodeRoundTripUnicodeLabels() {
    val items = listOf(ExpiryItem("card", "کارڈ 💳", LocalDate.of(2030, 6, 30)))
    assertEquals(items, ExpiryIndex.decode(ExpiryIndex.encode(items)))
  }
}
