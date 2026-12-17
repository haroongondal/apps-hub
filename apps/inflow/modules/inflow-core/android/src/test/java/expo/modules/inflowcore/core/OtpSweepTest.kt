package expo.modules.inflowcore.core

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class OtpSweepTest {
  private val sms = "com.google.android.apps.messaging"
  @Test fun anOldUrduDigitCodeIsFound() {
    val rows = listOf(
      StoredText(1, sms, "آپ کا کوڈ ۴۸۲۹۱۳ ہے"),
      StoredText(2, sms, "Your OTP is ٤٨٢٩١٣. Do not share it."),
      StoredText(3, sms, "PKR ۱,۵۰۰.۰۰ charged to your card. Never share your PIN ۰۰۰۰ with anyone"),
      StoredText(4, sms, "آج ۱۲ بجے ملیں"),
      StoredText(5, "com.whatsapp", "کوڈ ۴۸۲۹۱۳"),
      StoredText(6, sms, "Your OTP is 482913"),   // ASCII: Ingest already marked these when they arrived
    )
    assertEquals(listOf(1L, 2L), OtpSweep.marks(rows))
  }

  // The sentinel against the SQL conditions as written in ItemSql and SqlItemStore (pinned below; ItemSqlTest runs them): sending needs NULL, the screens need NULL or > now, the purge needs <= now.
  @Test fun aSweptItemIsKeptFromSendingStaysOnScreenAndIsNeverPurged() {
    val at: Long? = OtpSweep.KEEP_HIDDEN
    val sendable = at == null
    assertFalse("NEVER_SEND_FILTER, the queue filter and the Nexus shares need otp_expires_at IS NULL", sendable)
    val nows = listOf(0L, System.currentTimeMillis(), 4_102_444_800_000L /* 2100 */, 253_402_300_799_000L /* 9999-12-31 */, Long.MAX_VALUE - 1)
    for (now in nows) {
      assertFalse("purged at $now", at != null && at <= now)
      assertTrue("not listed on the screens at $now", at == null || at > now)
    }
    val store = File("src/main/java/expo/modules/inflowcore/android/SqlItemStore.kt").readText() + File("src/main/java/expo/modules/inflowcore/android/ItemSql.kt").readText()
    assertTrue(store.contains("  val NEVER_SEND_FILTER = \"i.otp_expires_at IS NULL AND "))
    assertTrue(store.contains("return \"i.otp_expires_at IS NULL AND (\$SMS_OR_EMAIL_TERMS OR \$pickedChat)"))
    assertTrue(store.contains("run(\"DELETE FROM items WHERE \${ItemSql.EXPIRED_OTP}\", now)"))
    assertTrue(store.contains("const val EXPIRED_OTP = \"otp_expires_at IS NOT NULL AND otp_expires_at <= ?\""))
    assertTrue(store.contains("private const val VISIBLE_I = \"(i.otp_expires_at IS NULL OR i.otp_expires_at > ?)\""))
    assertTrue(File("src/main/java/expo/modules/inflowcore/android/SqlBackfillStore.kt").readText().contains("i.otp_expires_at IS NULL"))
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
    val store = File("src/main/java/expo/modules/inflowcore/android/SqlItemStore.kt").readText() + File("src/main/java/expo/modules/inflowcore/android/ItemSql.kt").readText()
    assertTrue(store.contains("\"SELECT id, pkg, text FROM items WHERE otp_expires_at IS NULL AND (\${OtpSweep.DIGITS.joinToString(\" OR \") { \"instr(text, ?) > 0\" }})\""))
    assertTrue(store.contains("    OtpSweep.DIGITS.toList(),"))
    assertTrue(store.contains("run(\"UPDATE items SET otp_expires_at = ? WHERE id = ? AND otp_expires_at IS NULL\", expiresAt, id)"))
    val holder = File("src/main/java/expo/modules/inflowcore/android/StoreHolder.kt").readText()
    val sweep = holder.substringAfter("private fun sweepOtpDigits(").substringBefore("\n  }\n")
    val mark = "store.markOtp(id, OtpSweep.KEEP_HIDDEN)"
    assertTrue(sweep.indexOf("OtpSweep.needed(") in 0 until sweep.indexOf(mark))
    assertTrue("the marker is written after the marks", sweep.indexOf(mark) < sweep.indexOf("store.setMeta(OtpSweep.META, OtpSweep.DONE)"))
    assertFalse("no purge expiry", sweep.contains("OTP_TTL_MS") || sweep.contains("currentTimeMillis"))
    assertEquals(Long.MAX_VALUE, OtpSweep.KEEP_HIDDEN)
    assertTrue(holder.substringAfter("private fun backfillStep(").contains("if (started == null) {\n        sweepOtpDigits(store)\n        sweepStatedOtps(store)\n      }"))
  }

  // Wave 7: a code stated next to an amount and a money verb is a code now; the ones saved before are swept once, hidden, never deleted.
  @Test fun theSecondSweepHidesCodesStatedNextToAMoneyVerb() {
    val rows = listOf(
      StoredText(1, sms, "Rs. 500 will be debited from your JazzCash account. Your OTP is 4829."),
      StoredText(2, "com.google.android.gm", "PKR 2,000 to be paid to K-Electric. Your one-time password: ۴۸۲۹۱۳"),
      StoredText(3, sms, "PKR 2,000 debited from your A/C. Never share your OTP. Ref code 482913"),
      StoredText(4, "com.whatsapp", "OTP is 4829 bhai, PKR 500 sent"),
      StoredText(5, sms, "PKR 50,000 received from ALI in your UBL A/C *1733 on 01-OCT-2026 21:03 via your Raast ID. Tx ID 7224343340. OTP is 1234."),
    )
    assertEquals(listOf(1L, 2L), OtpSweep.statedMarks(rows))
    val wider = listOf(
      StoredText(11, sms, "Your OTP for Rs. 5,000 sent to Ali is 482913"),
      StoredText(12, sms, "OTP: 482-913. PKR 2,000 to be paid"),
      StoredText(13, sms, "4829 aapka OTP hai. Rs 500 debited"),
      StoredText(14, sms, "آپ کا کوڈ ۴۸۲۹ ہے۔ PKR 500 sent"),
      StoredText(15, sms, "Aap ka code 4829 hai, PKR 500 paid"),
    )
    assertEquals(listOf(11L, 12L, 13L, 14L, 15L), OtpSweep.statedMarks(wider))
    for (r in wider) assertTrue(r.text, OtpSweep.STATED_WORDS.any { it in r.text.lowercase() })
    assertTrue(OtpSweep.needed(null))
    assertEquals("otpStatedSweep4", OtpSweep.STATED_META)   // the wider rule runs again where the first version already ran
    assertFalse(OtpSweep.STATED_META == OtpSweep.META)
    // Every candidate word is lowercase (the query lowercases the text) and reaches the rule's words.
    assertTrue(OtpSweep.STATED_WORDS.all { it == it.lowercase() })
    for (r in rows.take(2)) assertTrue(OtpSweep.STATED_WORDS.any { it in r.text.lowercase() })
  }

  @Test fun theSecondSweepIsBoundOnceMarksOnlyUnmarkedRowsAndWritesItsMarkerLast() {
    val store = File("src/main/java/expo/modules/inflowcore/android/SqlItemStore.kt").readText() + File("src/main/java/expo/modules/inflowcore/android/ItemSql.kt").readText()
    assertTrue(store.contains("FROM items WHERE otp_expires_at IS NULL AND (\${OtpSweep.STATED_WORDS.joinToString(\" OR \") { \"instr(lower(COALESCE(email_text, text)), ?) > 0\" }})\""))
    assertTrue(store.contains("    OtpSweep.STATED_WORDS.toList(),"))
    val holder = File("src/main/java/expo/modules/inflowcore/android/StoreHolder.kt").readText()
    val sweep = holder.substringAfter("private fun sweepStatedOtps(").substringBefore("\n  }\n")
    val mark = "store.markOtp(id, OtpSweep.KEEP_HIDDEN)"
    assertTrue(sweep.indexOf("OtpSweep.needed(store.meta(OtpSweep.STATED_META))") in 0 until sweep.indexOf(mark))
    assertTrue(sweep.contains("OtpSweep.statedMarks(store.otpStatedCandidates())"))
    assertTrue(sweep.indexOf(mark) < sweep.indexOf("store.setMeta(OtpSweep.STATED_META, OtpSweep.DONE)"))
    assertFalse("no purge expiry", sweep.contains("OTP_TTL_MS") || sweep.contains("currentTimeMillis"))
  }
}
