package expo.modules.inflowcore.core

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class OtpSweepTest {
  private val sms = "com.google.android.apps.messaging"
  private val now = 1_800_000_000_000L
  private val ttl = 300_000L

  @Test fun anOldUrduDigitCodeIsMarkedLikeANewOtp() {
    val rows = listOf(
      StoredText(1, sms, "آپ کا کوڈ ۴۸۲۹۱۳ ہے"),
      StoredText(2, sms, "Your OTP is ٤٨٢٩١٣. Do not share it."),
      StoredText(3, sms, "PKR ۱,۵۰۰.۰۰ charged to your card. Never share your PIN ۰۰۰۰ with anyone"),
      StoredText(4, sms, "آج ۱۲ بجے ملیں"),
      StoredText(5, "com.whatsapp", "کوڈ ۴۸۲۹۱۳"),
      StoredText(6, sms, "Your OTP is 482913"),   // ASCII: Ingest already marked these when they arrived
    )
    assertEquals(listOf(1L to now + ttl, 2L to now + ttl), OtpSweep.marks(rows, now, ttl))
  }

  @Test fun itRunsOnceAndLooksOnlyForTheTwentyDigits() {
    assertTrue(OtpSweep.needed(null))
    assertTrue(OtpSweep.needed("0"))
    assertFalse(OtpSweep.needed(OtpSweep.DONE))
    assertEquals(20, OtpSweep.DIGITS.size)
    assertEquals(listOf("٠", "٩", "۰", "۹"), listOf(OtpSweep.DIGITS[0], OtpSweep.DIGITS[9], OtpSweep.DIGITS[10], OtpSweep.DIGITS[19]))
  }

  @Test fun aBankPatternIsNeverACodeHereOrInIngest() {
    assertFalse(OtpSweep.isOtp(sms, "PKR 50,000 received from ALI in your UBL A/C *1733 on 01-OCT-2026 21:03 via your Raast ID. Tx ID 7224343340. Code 1234."))
    assertTrue(File("src/main/java/expo/modules/inflowcore/core/Ingest.kt").readText().contains("private fun isOtp(pkg: String, text: String) = OtpSweep.isOtp(pkg, text)"))
  }

  // Source pins for the glue that cannot run here: bound parameters only, marks only unmarked rows, runs where the backfill runs, marker last.
  @Test fun theSweepIsBoundOnceAndRunsWithTheBackfill() {
    val store = File("src/main/java/expo/modules/inflowcore/android/SqlItemStore.kt").readText()
    assertTrue(store.contains("\"SELECT id, pkg, text FROM items WHERE otp_expires_at IS NULL AND (\${OtpSweep.DIGITS.joinToString(\" OR \") { \"instr(text, ?) > 0\" }})\""))
    assertTrue(store.contains("*OtpSweep.DIGITS.toTypedArray(),"))
    assertTrue(store.contains("run(\"UPDATE items SET otp_expires_at = ? WHERE id = ? AND otp_expires_at IS NULL\", expiresAt, id)"))
    val holder = File("src/main/java/expo/modules/inflowcore/android/StoreHolder.kt").readText()
    val sweep = holder.substringAfter("private fun sweepOtpDigits(").substringBefore("\n  }\n")
    assertTrue(sweep.indexOf("OtpSweep.needed(") in 0 until sweep.indexOf("store.markOtp(id, at)"))
    assertTrue("the marker is written after the marks", sweep.indexOf("store.markOtp(id, at)") < sweep.indexOf("store.setMeta(OtpSweep.META, OtpSweep.DONE)"))
    assertTrue(sweep.contains("Ingest.OTP_TTL_MS"))
    assertTrue(holder.substringAfter("private fun backfillStep(").contains("if (started == null) sweepOtpDigits(store)"))
  }
}
