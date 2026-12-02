package expo.modules.strongroomvault.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test

/** Wave 7: otpauth edges the vector tests don't reach (unicode labels, padding, bounds, HOTP). */
class OtpEdgeTest {
  private val secret = "JBSWY3DPEHPK3PXP" // 10 bytes

  @Test fun rawUnicodeLabelSurvivesAPercentEscapeElsewhere() {
    // A label typed or exported without escaping its letters, next to an escaped space: the letters must stay readable.
    val t = Otp.parse("otpauth://totp/Bänk%20Ltd:jürgen@example.com?secret=$secret")!!
    assertEquals("Bänk Ltd", t.issuer)
    assertEquals("jürgen@example.com", t.account)
  }

  @Test fun rawUrduIssuerAndEmojiSurviveAPercentEscape() {
    val t = Otp.parse("otpauth://totp/x?secret=$secret&issuer=بینک%20الفلاح 🔐")!!
    assertEquals("بینک الفلاح 🔐", t.issuer)
  }

  @Test fun percentEncodedUtf8LabelDecodes() {
    val t = Otp.parse("otpauth://totp/%D8%A8%DB%8C%D9%86%DA%A9:%F0%9F%94%90user?secret=$secret")!!
    assertEquals("بینک", t.issuer)
    assertEquals("🔐user", t.account)
  }

  @Test fun rawUnicodeWithoutAnyEscapeIsKeptAsIs() {
    val t = Otp.parse("otpauth://totp/مثال:علی?secret=$secret")!!
    assertEquals("مثال", t.issuer)
    assertEquals("علی", t.account)
  }

  @Test fun paddedLowercaseAndSpacedSecretsAllRead() {
    val plain = Otp.parse("otpauth://totp/a?secret=$secret")!!
    for (s in listOf("jbswy3dpehpk3pxp", "JBSW Y3DP EHPK 3PXP", "JBSWY3DPEHPK3PXP======", "JBSW%20Y3DP%20EHPK%203PXP")) {
      val t = Otp.parse("otpauth://totp/a?secret=$s")
      assertNotNull(s, t)
      assertEquals(s, Otp.code(plain, 59), Otp.code(t!!, 59))
    }
  }

  @Test fun nonBreakingSpacesAreWhitespace() {
    // Kotlin's isWhitespace includes U+00A0 and U+202F; the extension's parser must agree (otp.test.ts has the same case).
    assertEquals(10, Otp.parse("otpauth://totp/a?secret=JBSW%C2%A0Y3DP%E2%80%AFEHPK3PXP")!!.secret.size)
    assertEquals("Ex", Otp.parse("otpauth://totp/Ex:al?secret=$secret&issuer=%C2%A0")!!.issuer)
    assertEquals("al", Otp.parse("otpauth://totp/%C2%A0al%C2%A0?secret=$secret")!!.account)
  }

  @Test fun secretBoundsAreExact() {
    // 16 base32 chars = 10 bytes (the minimum); 15 chars = 9 bytes.
    assertNotNull(Otp.parse("otpauth://totp/a?secret=AAAAAAAAAAAAAAAA"))
    assertEquals("The secret is too short (needs at least 80 bits)", Otp.refusal("otpauth://totp/a?secret=AAAAAAAAAAAAAAA"))
    // 64 bytes is 103 chars (102.4 rounded up); 104 chars hold 65 bytes.
    assertNotNull(Otp.parse("otpauth://totp/a?secret=" + "A".repeat(103)))
    assertEquals("The secret is too long (at most 512 bits)", Otp.refusal("otpauth://totp/a?secret=" + "A".repeat(104)))
  }

  @Test fun digitsAndPeriodBounds() {
    assertNotNull(Otp.parse("otpauth://totp/a?secret=$secret&digits=8&period=15"))
    assertNotNull(Otp.parse("otpauth://totp/a?secret=$secret&period=120"))
    assertEquals("Digits must be 6 or 8", Otp.refusal("otpauth://totp/a?secret=$secret&digits=7"))
    assertEquals("The period must be 15–120 seconds", Otp.refusal("otpauth://totp/a?secret=$secret&period=14"))
    assertEquals("The period must be 15–120 seconds", Otp.refusal("otpauth://totp/a?secret=$secret&period=121"))
    assertEquals("The QR's period is not a number", Otp.refusal("otpauth://totp/a?secret=$secret&period=99999999999"))
    assertEquals("The QR's digit count is not a number", Otp.refusal("otpauth://totp/a?secret=$secret&digits=six"))
  }

  @Test fun hotpIsRefusedWithItsOwnWords() {
    assertEquals("Counter-based codes are not supported", Otp.refusal("otpauth://hotp/a?secret=$secret&counter=1"))
    assertEquals("Counter-based codes are not supported", Otp.refusal("OTPAUTH://HOTP/a?secret=$secret"))
  }

  @Test fun algorithmsReadWithoutCase() {
    assertEquals(Otp.Digest.SHA256, Otp.parse("otpauth://totp/a?secret=$secret&algorithm=sha256")!!.algorithm)
    assertEquals(Otp.Digest.SHA512, Otp.parse("otpauth://totp/a?secret=$secret&algorithm=Sha512")!!.algorithm)
    assertEquals("The QR names an algorithm Strongroom doesn't know", Otp.refusal("otpauth://totp/a?secret=$secret&algorithm=MD5"))
  }

  @Test fun theLastSecondOfAPeriodReadsOne() {
    val t = Otp.parse("otpauth://totp/a?secret=$secret")!!
    assertEquals(30, Otp.state(t, 0).secondsLeft)
    assertEquals(1, Otp.state(t, 29).secondsLeft)
    assertEquals(30, Otp.state(t, 30).secondsLeft)
  }

  @Test fun aTruncatedEscapeIsRefused() {
    assertEquals("This QR is malformed", Otp.refusal("otpauth://totp/a%2?secret=$secret"))
    assertNull(Otp.parse("otpauth://totp/a?secret=$secret&issuer=%E"))
  }
}
