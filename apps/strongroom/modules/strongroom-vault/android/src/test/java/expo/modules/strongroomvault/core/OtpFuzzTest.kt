package expo.modules.strongroomvault.core

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** Seeded fuzzing of the otpauth grammar and base32: only the documented refusals, and parsed codes keep their bounds. */
class OtpFuzzTest {
  private val refusals = setOf(
    "This QR is not an authenticator code",
    "Counter-based codes are not supported",
    "The QR holds no secret key",
    "The QR names an algorithm Strongroom doesn't know",
    "The QR's digit count is not a number",
    "The QR's period is not a number",
    "The QR's secret is not valid base32",
    "The secret is too short (needs at least 80 bits)",
    "The secret is too long (at most 512 bits)",
    "Digits must be 6 or 8",
    "The period must be ${Otp.MIN_PERIOD}–${Otp.MAX_PERIOD} seconds",
    "This QR is malformed",
  )

  private fun FuzzKit.uri(): String {
    if (chance(0.4)) {
      val label = pick(listOf("Example:me@example.com", "گوگل:میرا", "only", "%F0%9F%98%80:x", " A : b "))
      var u = "otpauth://totp/$label?secret=" + MigrationImport.base32Of(bytes(10 + int(55)))
      if (chance(0.5)) u += "&" + pick(listOf("algorithm=SHA256", "digits=8", "period=60", "issuer=%D8%A7", "issuer=", "x"))
      return u
    }
    val params = List(int(7)) {
      when (int(8)) {
        0, 1 -> {
          var s = MigrationImport.base32Of(bytes(pick(listOf(0, 5, 9, 10, 20, 32, 64, 65, 80)))).trimEnd('=')
          if (chance(0.2)) s = s.lowercase()
          if (chance(0.2)) s = s.chunked(4).joinToString(" ")
          if (chance(0.2)) s += "==="
          if (chance(0.1)) s = mutate(s)
          "secret=$s"
        }
        2 -> "algorithm=" + pick(listOf("SHA1", "sha256", "Sha512", "MD5", "", "ſha1", "SHA-1"))
        3 -> "digits=" + pick(listOf("6", "8", "7", "+6", "06", "٦", "", "2147483648", "-6"))
        4 -> "period=" + pick(listOf("30", "15", "14", "120", "121", "+30", "-30", "", "1e2", "６０"))
        5 -> "issuer=" + pick(listOf("Example", "", "%20", "گوگل", "A%3AB", junk(5)))
        6 -> pick(listOf("", "secret", "x=y", "counter=1", "image=https://x/y.png"))
        else -> junk(6)
      }
    }
    val scheme = pick(listOf("otpauth", "otpauth", "OTPAUTH", "otpauth-migration", "otp", "", " otpauth"))
    val sep = pick(listOf("://", "://", ":", ":/", ":///"))
    val type = pick(listOf("totp", "totp", "TOTP", "tOtP", "hotp", "tot", ""))
    val label = pick(listOf("", "Example", "Example:me@example.com", "Ex%3Ample", "گوگل:میرا", "😀:a", " : ", junk(6)))
    var u = "$scheme$sep$type/$label"
    if (params.isNotEmpty() || chance(0.8)) u += "?" + params.joinToString("&")
    return if (chance(0.3)) mutate(u, junk(8)) else u
  }

  @Test fun otpauthFuzzOnlyRefusesWithKnownWordsAndKeepsBounds() {
    val f = FuzzKit(0x5eed0001)
    var parsed = 0
    repeat(4000) {
      val uri = f.uri()
      val t = FuzzKit.timed(1000, { uri }) { Otp.parse(uri) }
      val why = Otp.refusal(uri)
      assertEquals(uri, t == null, why != null)
      if (t == null) {
        assertTrue("unknown refusal $why for $uri", why in refusals)
        return@repeat
      }
      parsed++
      assertEquals(uri, t.raw)
      assertTrue(t.digits == 6 || t.digits == 8)
      assertTrue(t.period in Otp.MIN_PERIOD..Otp.MAX_PERIOD)
      assertTrue(t.secret.size in Otp.MIN_SECRET_BYTES..Otp.MAX_SECRET_BYTES)
      for (s in listOf(t.issuer, t.account)) assertTrue(uri, s == null || (s.isNotEmpty() && s == s.trim()))
      assertArrayEquals(t.secret, Otp.base32(MigrationImport.base32Of(t.secret)))
      for (at in listOf(0L, 59L, 1_700_000_000L, 4_102_444_800L)) {
        val state = Otp.state(t, at)
        assertTrue(state.code, state.code.length == t.digits && state.code.all { it in '0'..'9' })
        assertTrue(state.secondsLeft in 1..t.period)
      }
    }
    assertTrue("only $parsed parsed", parsed > 400)
  }

  @Test fun base32FuzzNeverThrowsAndCanonicalTextRoundTrips() {
    val f = FuzzKit(0x5eed0002)
    repeat(3000) {
      val bytes = f.bytes(f.int(80))
      val text = MigrationImport.base32Of(bytes)
      val back = Otp.base32(text)
      if (bytes.isEmpty()) assertEquals(null, back) else assertArrayEquals(bytes, back)
      val noisy = f.mutate(text, f.junk(4))
      val out = Otp.base32(noisy) ?: return@repeat
      val symbols = noisy.count { it in 'A'..'Z' || it in 'a'..'z' || it in '2'..'7' }
      assertTrue(noisy, noisy.all { it in 'A'..'Z' || it in 'a'..'z' || it in '2'..'7' || it == '=' || it.isWhitespace() })
      assertEquals(noisy, symbols * 5 / 8, out.size)
    }
  }
}
