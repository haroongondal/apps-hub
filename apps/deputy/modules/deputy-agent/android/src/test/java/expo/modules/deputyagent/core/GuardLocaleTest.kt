package expo.modules.deputyagent.core

import java.util.Locale
import org.junit.Assert.assertEquals
import org.junit.Test

/** Wave 14: the limit copy is English, so its numbers are too, whatever language the phone is set to. */
class GuardLocaleTest {
  private fun <T> inLocale(tag: String, block: () -> T): T {
    val before = Locale.getDefault()
    Locale.setDefault(Locale.forLanguageTag(tag))
    try {
      return block()
    } finally {
      Locale.setDefault(before)
    }
  }

  private val guard = Guard(Caps(maxCostUsd = 1.5, dailyCostUsd = 5.0), Prices.geminiFlashLite, { 0L }, 0.0)

  @Test fun theCostLimitsUseADotAndWesternDigitsOnAGermanPhone() = inLocale("de-DE") {
    assertEquals("Stopped at the $1.50 limit for one task.", guard.describe(Cap.COST))
    assertEquals("Stopped at the $5.00 daily limit.", guard.describe(Cap.DAILY))
  }

  @Test fun theCostLimitsUseWesternDigitsOnAnArabicOrPersianPhone() {
    for (tag in listOf("ar-EG", "fa-IR")) inLocale(tag) {
      assertEquals(tag, "Stopped at the $1.50 limit for one task.", guard.describe(Cap.COST))
    }
  }
}
