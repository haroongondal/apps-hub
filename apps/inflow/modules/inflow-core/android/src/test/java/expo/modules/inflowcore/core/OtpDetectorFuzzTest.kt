package expo.modules.inflowcore.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Wave 16: OtpDetector (with Ingest's rule in OtpSweep) on mutated texts and on codes generated in every way a bank or shop states one. */
class OtpDetectorFuzzTest {
  private val sms = "com.google.android.apps.messaging"

  private val fixtures = listOf(
    "Your OTP is 482913. Do not share it.", "123456 is your verification code", "OTP 123456 for PKR 25,000 at Daraz",
    "PKR 1,500.00 charged to your card. Never share your PIN 0000 with anyone", "my pin is 4455", "ONE-TIME password 5521",
    "Use One Time passcode 5521 to log in", "Please verify with 5521", "Decoded 5521 items", "آپ کا کوڈ ۴۸۲۹۱۳ ہے",
    "Your OTP is ٤٨٢٩١٣. Do not share it.", "Your verification code is 48۲۹13", "آپ کا کوڈ ۱۲۳۴۵۶۷۸۹ ہے", "OTP ۴۸۲۹۱۳",
    "Rs. 500 will be debited. Your OTP is 4829", "Your OTP for Rs. 5,000 sent to Ali is 482913", "code 4829 hai", "OTP: 482-913",
    "Never share your OTP. Tx ID: 4829", "Ref code 482913", "Your OTP is 4 8 2 9 1 3", "رمز التحقق ٤٨٢٩",
    "Mahana 5GB 12 ghantay main khatam ho jaye gi. Mazeed data ke liye Jazz World app dekhein.",
    "Dear Customer,\nPKR 593,249.01 Credited to your A/C: 0847-1***2310 on 13-Nov-26 at 12:02:54\nBal: Reply with AB\n021111225111",
    "PKR 2490 has been transferred to Test Shop from your BAFL A/C *2310 on 11-Nov-2026 at 12:30 via QR Tx ID FT26315ABCDEFGH1",
    Samples.ALFALAH_EMAIL,
  )

  @Test fun mutatedTextsKeepTheRulesShape() {
    Fuzz.each("otp mutant", Fuzz.mutants(16_101L, fixtures, 4000)) { text ->
      val folded = OtpDetector.fold(text)
      assertEquals("fold is stable", folded, OtpDetector.fold(folded))
      assertTrue("fold leaves no foreign digit", folded.none(Digits::foreign))
      assertTrue("fold leaves no invisible mark", folded.none { Character.getType(it) == Character.FORMAT.toInt() })
      val code = OtpDetector.isCode(text)
      if (OtpDetector.statesCode(sms, text)) assertTrue("a stated code is a code", code)
      assertEquals(code, OtpDetector.isOtp(sms, text))
      for (pkg in OtpDetector.EXEMPT_PKGS) {
        assertFalse("a chat app is never marked", OtpDetector.isOtp(pkg, text))
        assertFalse(OtpDetector.statesCode(pkg, text))
      }
      // Ingest's rule: a bank pattern is money news, else the detector decides.
      assertEquals(code && BankParser.parse(text) == null, OtpSweep.isOtp(sms, text))
    }
  }

  private val names = listOf("Ali", "MUHAMMAD ALI KHAN", "Some Person TMB", "K-Electric (Pvt) Ltd", "علی خان", "JAYISHA NOOR (Meezan Bank)", "Daraz")

  private fun codeShown(r: FuzzRng): String {
    val n = r.range(4, 8)
    val ascii = List(n) { '0' + r.int(10) }.joinToString("")
    val split = when (r.int(5)) {
      // Split once in the middle (halves of 2 to 4 digits), as banks print "482-913" or "4829 1234".
      0 -> ascii.substring(0, n / 2) + r.pick(listOf("-", " ", "\u2011", "\u00A0", "\u2212")) + ascii.substring(n / 2)
      1 -> ascii.toList().joinToString(r.pick(listOf(" ", "-")))
      else -> ascii
    }
    return Fuzz.digitsIn(r.pick(listOf('0', '0', '٠', '۰')), split)
  }

  private fun stated(r: FuzzRng): String {
    val code = codeShown(r)
    val amt = r.pick(listOf("PKR", "Rs.", "Rs")) + " " + Fuzz.money(r, r.long(10_000_000) + 100)
    val name = r.pick(names)
    val text = r.pick(
      listOf(
        "Your OTP is $code. Do not share it with anyone.",
        "OTP: $code",
        "Your verification code is $code",
        "$code is your OTP for login",
        "$code is your verification code",
        "Aapka OTP $code hai. Kisi ko na batayein.",
        "آپ کا کوڈ $code ہے",
        "او ٹی پی $code",
        "Your OTP for $amt sent to $name is $code",
        "$amt will be debited from your account. Your OTP is $code",
        "Your OTP for Raast payment of $amt to $name is $code. Never share it.",
        "Your one-time password for $amt to be sent to $name from your A/C *2310 is $code",
        "Your security code for the transfer of $amt to $name is $code",
        "OTP to confirm $amt paid to $name: $code",
      ),
    )
    // Invisible marks and odd spaces a phone or a gateway adds must not hide the code.
    return when (r.int(4)) {
      0 -> text.replace(" ", r.pick(listOf("\u00A0", "\u2009", "  ", " \u200B")))
      1 -> "\u200F" + text
      else -> text
    }
  }

  @Test fun aStatedCodeIsAlwaysACodeAndNeverMoney() {
    val r = FuzzRng(16_102L)
    Fuzz.each("stated", List(3000) { stated(r) }) { text ->
      assertTrue("stated", OtpDetector.statesCode(sms, text))
      assertTrue("Ingest marks it", OtpSweep.isOtp(sms, text))
      assertNull("never a transaction", BankParser.parse(text))
    }
  }

  @Test fun longTextsStayQuick() {
    val parts = listOf("OTP ", "Your OTP for Rs. 1 sent to ", "is ", "1 ", "4 8 2 9 ", "code ", "کوڈ ", "PKR 1,", "1,000.", "0-0-0-0 ", "\u200B")
    val r = FuzzRng(16_103L)
    val inputs = parts.map { it.repeat(20_000 / it.length) } + List(40) { List(4000) { r.pick(parts) }.joinToString("") }
    Fuzz.each("otp long", inputs, limitMs = 2000) { text ->
      OtpDetector.isOtp(sms, text)
      OtpDetector.statesCode(sms, text)
      OtpDetector.hasKeyword(text)
    }
  }
}
