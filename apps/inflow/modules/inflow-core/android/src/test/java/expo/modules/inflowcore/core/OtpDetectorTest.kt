package expo.modules.inflowcore.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class OtpDetectorTest {
  private val sms = "com.google.android.apps.messaging"

  private val alfalahCredit = "Dear Customer,\n" +
    "PKR 593,249.01 Credited to your A/C: 0847-1***2310 on 13-Nov-26 at 12:02:54\n" +
    "Bal: Reply with AB\n" +
    "021111225111"
  private val alfalahDebit = "Dear Customer,\n" +
    "Your Debit Card against A/C: 0847-1***2310 is charged for PKR 1,500.00 on 12-Nov-26 at 16:23:38 " +
    "at SHAAFI INTERNATIONAL HOSPIslamabad PK."
  private val ublRaast = "PKR 50,000 received from HAROON MUKHTAR* in your UBL A/C *1733 on 01-OCT-2026 21:03 " +
    "via your Raast ID. Tx ID 7224343340. For info 111825888."
  private val jazz = "Mahana 5GB 12 ghantay main khatam ho jaye gi. Mazeed data ke liye Jazz World app dekhein."
  private val jazzWithKeywordNoDigits = "Mahana 5GB 12 ghantay main khatam ho jaye gi. " +
    "Verification ke baghair data nahi milega, Jazz World app dekhein."

  @Test fun ownerSamplesAreNotOtp() {
    for (text in listOf(alfalahCredit, alfalahDebit, ublRaast, jazz, jazzWithKeywordNoDigits)) {
      assertFalse(text, OtpDetector.isOtp(sms, text))
    }
  }

  @Test fun plainOtps() {
    assertTrue(OtpDetector.isOtp(sms, "Your OTP is 482913. Do not share it."))
    assertTrue(OtpDetector.isOtp(sms, "123456 is your verification code"))
  }

  @Test fun otpNamingAnAmountIsStillOtp() {
    assertTrue(OtpDetector.isOtp(sms, "OTP 123456 for PKR 25,000 at Daraz"))
  }

  @Test fun transactionWithPinWordIsNot() {
    assertFalse(
      OtpDetector.isOtp(sms, "PKR 1,500.00 charged to your card. Never share your PIN 0000 with anyone"),
    )
  }

  @Test fun chatAppsExempt() {
    assertFalse(OtpDetector.isOtp("com.whatsapp", "code 4455"))
    assertFalse(OtpDetector.isOtp("com.whatsapp", "my pin is 4455"))
    for (pkg in OtpDetector.EXEMPT_PKGS) assertFalse(pkg, OtpDetector.isOtp(pkg, "OTP 482913"))
    assertEquals(
      setOf(
        "com.whatsapp", "com.whatsapp.w4b", "org.telegram.messenger",
        "org.thoughtcrime.securesms", "com.facebook.orca", "com.instagram.android",
      ),
      OtpDetector.EXEMPT_PKGS,
    )
  }

  @Test fun keywordsMatchWholeWordsAnyCase() {
    assertTrue(OtpDetector.isOtp(sms, "ONE-TIME password 5521"))
    assertTrue(OtpDetector.isOtp(sms, "Use One Time passcode 5521 to log in"))
    assertTrue(OtpDetector.isOtp(sms, "Please verify with 5521"))
    assertFalse(OtpDetector.isOtp(sms, "Decoded 5521 items"))
    assertFalse(OtpDetector.isOtp(sms, "Spinning 5521 times"))
  }

  @Test fun urduKeywordMatches() {
    assertTrue(OtpDetector.isOtp(sms, "آپ کا کوڈ 482913 ہے"))
    assertFalse(OtpDetector.isOtp(sms, "آپ کا کوڈ ہے"))
  }

  @Test fun needsAStandaloneFourToEightDigitToken() {
    assertFalse(OtpDetector.isOtp(sms, "Your code is 123"))
    assertFalse(OtpDetector.isOtp(sms, "Your code is 123456789"))
    assertTrue(OtpDetector.isOtp(sms, "Your code is 12345678"))
    assertFalse(OtpDetector.isOtp(sms, "Your code will arrive soon"))
  }

  @Test fun amountsAndDecimalsAreNotTokens() {
    assertFalse(OtpDetector.isOtp(sms, "Reset your password to get PKR 12,3456 off"))
    assertFalse(OtpDetector.isOtp(sms, "Verification fee is 1500.50 today"))
    assertFalse(OtpDetector.isOtp(sms, "Verify balance 1,500.00 now"))
  }

  @Test fun keywordIsExposed() {
    assertTrue(OtpDetector.hasKeyword("Your one-time password"))
    assertFalse(OtpDetector.hasKeyword("Transaction Successful"))
  }

  // P6: the JVM reads \d as ASCII only, so Urdu (U+06F0..06F9) and Arabic (U+0660..0669) digits are folded before the check.
  @Test fun urduAndArabicDigitCodesAreCodes() {
    assertTrue(OtpDetector.isOtp(sms, "آپ کا کوڈ ۴۸۲۹۱۳ ہے"))
    assertTrue(OtpDetector.isOtp(sms, "Your OTP is ٤٨٢٩١٣. Do not share it."))
    assertTrue(OtpDetector.isOtp(sms, "Your verification code is 48۲۹13"))
    assertFalse("three Urdu digits are not a code", OtpDetector.isOtp(sms, "آپ کا کوڈ ۱۲۳ ہے"))
    assertFalse("nine Urdu digits are not a code", OtpDetector.isOtp(sms, "آپ کا کوڈ ۱۲۳۴۵۶۷۸۹ ہے"))
    for (pkg in OtpDetector.EXEMPT_PKGS) assertFalse(pkg, OtpDetector.isOtp(pkg, "OTP ۴۸۲۹۱۳"))
  }

  @Test fun anUrduDigitTransactionIsNotACodeButAnUrduDigitCodeNamingAnAmountIs() {
    assertFalse(OtpDetector.isOtp(sms, "PKR ۱,۵۰۰.۰۰ charged to your card. Never share your PIN ۰۰۰۰ with anyone"))
    assertTrue(OtpDetector.isOtp(sms, "OTP ۱۲۳۴۵۶ for PKR ۲۵,۰۰۰ at Daraz"))
  }

  @Test fun foldingKeepsEveryOtherCharacterAndTheLength() {
    val text = "کوڈ ۰۱۲۳۴۵۶۷۸۹ ٠١٢٣٤٥٦٧٨٩ 0123 ٫٬"
    val folded = Digits.ascii(text)
    assertEquals("کوڈ 0123456789 0123456789 0123 ٫٬", folded)
    assertEquals(text.length, folded.length)
    assertEquals("plain 123", Digits.ascii("plain 123"))
    // Any decimal digit: fullwidth (U+FF10..FF19) and Devanagari (U+0966..096F) too; superscripts and Roman numerals are not.
    assertEquals("0123456789 0123456789", Digits.ascii("\uFF10\uFF11\uFF12\uFF13\uFF14\uFF15\uFF16\uFF17\uFF18\uFF19 \u0966\u0967\u0968\u0969\u096A\u096B\u096C\u096D\u096E\u096F"))
    assertEquals("x\u00B2 \u216B", Digits.ascii("x\u00B2 \u216B"))
    assertTrue(OtpDetector.isOtp(sms, "Your OTP is \uFF14\uFF18\uFF12\uFF19\uFF11\uFF13"))
    assertTrue(OtpDetector.isOtp(sms, "\u0906\u092A\u0915\u093E OTP \u096A\u096E\u0968\u096F\u0967\u0969 \u0939\u0948"))
    assertTrue(150_000L in Amounts.inText("PKR \uFF11,\uFF15\uFF10\uFF10"))
  }

  // Owner decision P6: these texts stay treated as codes (it fails safe: they are kept from the AI and the Nexus shares).
  // This records today's behaviour so that a later change is deliberate.
  @Test fun pinResetAndDeviceRegisteredTextsStayCodes() {
    assertTrue(OtpDetector.isOtp(sms, "Your PIN has been reset successfully. If you did not request this, call 1326."))
    assertTrue(OtpDetector.isOtp(sms, "آپ کا PIN ری سیٹ ہو گیا ہے۔ اگر یہ آپ نے نہیں کیا تو ۱۳۲۶ پر کال کریں"))
    assertTrue(OtpDetector.isOtp(sms, "Your device has been registered for mobile banking. Verification done. If this was not you, call 1326."))
  }

  // A wallet or bank that names the amount and a money verb next to the code ("will be debited", "to be paid") must not send the code to the AI.
  @Test fun aCodeStatedOutrightIsACodeEvenNextToAnAmountAndAMoneyVerb() {
    assertTrue(OtpDetector.isOtp(sms, "Rs. 500 will be debited from your JazzCash account. Your OTP is 4829."))
    assertTrue(OtpDetector.isOtp(sms, "OTP: 482913 to confirm PKR 2,000 to be paid to K-Electric. Do not share."))
    assertTrue(OtpDetector.isOtp(sms, "482913 is your verification code for PKR 10,000 sent to Ali"))
    assertTrue(OtpDetector.isOtp(sms, "PKR 1,000 will be transferred. One-time password: ۴۸۲۹۱۳"))
    assertTrue(OtpDetector.isOtp(sms, "PKR 1,000 will be charged. Your OTP code is 4829"))
  }

  @Test fun aTransactionThatOnlyWarnsAboutCodesStaysATransaction() {
    assertFalse(OtpDetector.isOtp(sms, "PKR 2,000 debited from your A/C. Never share your OTP. Ref code 482913"))
    assertFalse(OtpDetector.isOtp(sms, "PKR 2,000 sent to Ali. Never share OTP or PIN with anyone. Tx ID 48291377"))
    assertFalse(OtpDetector.isOtp(sms, "PKR 5,000 received. Your OTP is never asked by the bank. Call 042111225111"))
  }

  // Wave 7 review: the code a few words after the code word, split once, before the word, or in Urdu still counts, next to money too.
  @Test fun aCodeStatedFurtherOffSplitOrInUrduIsACode() {
    for (t in listOf(
      "Your OTP for Rs. 5,000 sent to Ali is 482913",
      "OTP: 482-913",
      "OTP 482 913",
      "4829 aapka OTP hai",
      "آپ کا کوڈ ۴۸۲۹ ہے",
      "آپ کا او ٹی پی ۴۸۲۹۱۳ ہے۔ PKR 500 debited",
      "Aap ka code 4829 hai. Rs 2,000 paid to Daraz",
      "Your verification code for the PKR 1,000 payment sent to Ali is 48 29",
      "482913 is your one-time password for PKR 2,000 sent",
    )) {
      assertTrue(t, OtpDetector.isOtp(sms, t))
      assertTrue(t, OtpDetector.statesCode(sms, t))
    }
    assertFalse(OtpDetector.statesCode("com.whatsapp", "4829 aapka OTP hai"))
  }

  @Test fun realTransactionsWithAmountsStayTransactions() {
    for (t in listOf(
      "PKR 2,000 sent to Ali. Never share your OTP. Tx ID: 48291377",
      "PKR 2,000 debited from your A/C. Never share your OTP. Ref code 482913",
      "PKR 5,000 received. Your OTP is never asked by the bank. Call 042111225111",
      "PKR 1,500.00 charged to your card. Never share your PIN 0000 with anyone",
      "PKR 3,000 paid to K-Electric. Consumer code 123456. Never share OTP!",
      "Rs. 1,250 sent to Ali on 12-11-2026. OTP was not needed. Ref 4829 1234",
    )) assertFalse(t, OtpDetector.isOtp(sms, t))
  }

  // Wave 9 red team: a code split by a no-break, thin or narrow space, a non-breaking hyphen or an en dash, or a double space, and
  // the Arabic words for code (رمز, الكود, Urdu کوڈ written with the Arabic kaf), were read as ordinary text and could reach the AI.
  @Test fun aCodeSplitByAnyUnicodeSpaceOrDashIsACode() {
    for (sep in listOf("\u00A0", "\u2011", "\u2013", "\u2009", "\u202F", "  ", "\u2212")) {
      val t = "Your OTP is 482${sep}913"
      assertTrue(t, OtpDetector.isOtp(sms, t))
      assertTrue(t, OtpDetector.statesCode(sms, t))
    }
    assertTrue(OtpDetector.isOtp(sms, "PKR 1,000 will be charged. Your OTP is 482\u00A0913"))
    assertTrue("bidi isolates around the code", OtpDetector.isOtp(sms, "Rs. 500 will be debited. Your OTP is \u20684829\u2069"))
    assertTrue("a soft hyphen inside the word", OtpDetector.isOtp(sms, "Your O\u00ADTP is 482913"))
    assertFalse(OtpDetector.isOtp(sms, "PKR 2,000 sent to Ali. Never share your OTP. Tx ID:\u00A048291377"))
    assertEquals("482 913 482-913", OtpDetector.fold("482\u00A0\u2009913 482\u2011913"))
  }

  @Test fun arabicCodeWordsAreKeywords() {
    for (t in listOf("رمز التحقق الخاص بك: 482913", "الكود 4821", "كوڈ ۴۸۲۹۱۳ ہے", "رمز التحقق هو ٤٨٢٩١٣", "وللكود 4821")) {
      assertTrue(t, OtpDetector.isOtp(sms, t))
    }
    assertTrue(OtpDetector.hasKeyword("رمزك"))
    assertFalse("a longer word holding رمز is not the word", OtpDetector.hasKeyword("رمزية"))
    assertFalse(OtpDetector.isOtp(sms, "الكود سيصل قريبا"))
    for (pkg in OtpDetector.EXEMPT_PKGS) assertFalse(pkg, OtpDetector.isOtp(pkg, "الكود 4821"))
  }

  // Owner ruling (Wave 9): one space or dash between every digit is a code next to a code word; alone it is not.
  @Test fun aCodeSpelledOutDigitByDigitNextToACodeWordIsACode() {
    for (t in listOf("Your OTP is 4 8 2 9 1 3", "OTP: 4-8-2-9", "Rs. 500 will be debited. Your OTP is 4 8 2 9", "4 8 2 9 1 3 is your verification code")) {
      assertTrue(t, OtpDetector.isOtp(sms, t))
      assertTrue(t, OtpDetector.statesCode(sms, t))
    }
    assertFalse("nine digits", OtpDetector.statesCode(sms, "Your OTP is 4 8 2 9 1 3 7 7 5"))
    assertFalse("no code word", OtpDetector.isOtp(sms, "Rows 1 2 3 4 are free"))
    assertFalse(OtpDetector.isOtp(sms, "PKR 2,000 sent to Ali. Never share your OTP. Seats 1 2 3 4"))
  }

  // Owner ruling (Wave 9): a code with no code word stays an ordinary message; hiding it would hide real transactions too.
  @Test fun aCodeWithNoCodeWordStaysAMessage() {
    assertFalse(OtpDetector.isOtp(sms, "Use 482913 to sign in to Daraz"))
  }

  @Test fun isCodeIsTheRuleWithoutTheChatExemption() {
    for (pkg in OtpDetector.EXEMPT_PKGS) assertFalse(pkg, OtpDetector.isOtp(pkg, "Your OTP is 482913"))
    assertTrue(OtpDetector.isCode("Your OTP is 482913"))
    assertFalse(OtpDetector.isCode("dinner at 8?"))
  }

  // Wave 9 red team: a code word written against the code with nothing between ("کوڈ۴۸۲۹۱۳", "code482913") was not read as a code word.
  @Test fun aCodeWordRightAgainstTheCodeIsACode() {
    for (t in listOf("OTP482913", "code:482913", "رمز482913", "کوڈ۴۸۲۹۱۳", "code482913", "otp_482913", "Your PIN4829")) {
      assertTrue(t, OtpDetector.isOtp(sms, t))
    }
    assertFalse(OtpDetector.isOtp(sms, "Decoded5521 items"))
    assertFalse(OtpDetector.isOtp(sms, "Spinning5521 times"))
  }

  // Wave 16 fuzz: a bank's OTP names the amount and the payee before "is", and a long name pushed the code past the old 40-character gap
  // (or a dot inside a name, "Daraz.pk", ended the sentence).
  // With a money verb in the text ("to be sent") the code was then read as a transaction: kept, shown and sent to the AI.
  @Test fun aCodeAfterALongAmountAndPayeeIsStillStated() {
    val texts = listOf(
      "Your one-time password for PKR 48,642.13 to be sent to Ali Khan from your A/C *2310 is 453264",
      "Your OTP for Raast payment of Rs. 47,009.34 to JAYISHA NOOR (Meezan Bank) is 42403154. Never share it.",
      "Your security code for the transfer of Rs. 19,489.41 to Some Person TMB is ٨١٢١٠",
      "Your one-time password for PKR 2465.41 to be sent to Daraz.pk from your A/C: 0847-1***2310 is 218752",
    )
    for (t in texts) {
      assertTrue(t, OtpDetector.statesCode(sms, t))
      assertTrue(t, OtpSweep.isOtp(sms, t))
    }
    // Still one sentence only: a code after a full stop is not stated by the code word before it.
    assertFalse(OtpDetector.statesCode(sms, "Never share your OTP with anyone. Your balance on 12 Nov is 48291"))
  }

  // Only an amount AND a money verb make a code-like text money news; an amount alone still counts as a code (fails toward hiding it).
  @Test fun aCodeNamingAnAmountWithoutAMoneyVerbIsStillOtp() {
    val text = "Verification PIN 4829 for your Rs. 2,000 order at Daraz."
    assertFalse("not stated outright", OtpDetector.statesCode(sms, text))
    assertTrue(OtpDetector.isOtp(sms, text))
  }
}
