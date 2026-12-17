package expo.modules.strongroomvault.core

import java.io.ByteArrayInputStream
import java.io.InputStream
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** "Scan from a picture" (DESIGN §15.4, 2026-12-02): the read and decode bounds and the choice among a picture's QR codes. */
class PictureScanTest {
  private val totp = "otpauth://totp/Acme:ana%40acme.example?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&issuer=Acme"
  private val other = "otpauth://totp/Other:bo?secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP"
  private val export = "otpauth-migration://offline?data=CjEKCkhlbGxvId6tvu8SGHRlc3RAZXhhbXBsZS5jb20aBUFjbWUgASgBMAIQARgBIAA%3D"
  private val shop = "https://shop.example/app"

  private fun refused(o: PictureScan.Outcome) = (o as PictureScan.Outcome.Refused).message
  private fun found(o: PictureScan.Outcome) = (o as PictureScan.Outcome.Found).text

  @Test fun oneAuthenticatorQrIsFound() {
    assertEquals(totp, found(PictureScan.choose(listOf(totp), PictureScan.Mode.TOTP)))
  }

  @Test fun theSameQrReadTwiceCountsOnce() {
    assertEquals(totp, found(PictureScan.choose(listOf(totp, " $totp "), PictureScan.Mode.TOTP)))
  }

  @Test fun noQrIsRefusedPlainly() {
    assertEquals(PictureScan.NO_CODE, refused(PictureScan.choose(emptyList(), PictureScan.Mode.TOTP)))
    assertEquals(PictureScan.NO_CODE, refused(PictureScan.choose(listOf("", "  "), PictureScan.Mode.EXPORT)))
  }

  @Test fun twoAuthenticatorQrsAreRefusedNotGuessed() {
    assertEquals(PictureScan.SEVERAL, refused(PictureScan.choose(listOf(totp, other), PictureScan.Mode.TOTP)))
  }

  @Test fun anAuthenticatorQrBesideAnotherQrWins() {
    assertEquals(totp, found(PictureScan.choose(listOf(shop, totp), PictureScan.Mode.TOTP)))
    assertEquals(export, found(PictureScan.choose(listOf(totp, export), PictureScan.Mode.EXPORT)))
    assertEquals(totp, found(PictureScan.choose(listOf(export, totp), PictureScan.Mode.TOTP)))
  }

  @Test fun aSingleOtherQrGetsTheCameraScansRefusal() {
    val o = PictureScan.choose(listOf(shop), PictureScan.Mode.TOTP)
    assertEquals(shop, (o as PictureScan.Outcome.Other).text)
    assertEquals("This QR is not an authenticator code", Otp.refusal(o.text))
  }

  @Test fun severalOtherQrsAreRefusedPerMode() {
    assertEquals(PictureScan.NONE_FOR_TOTP, refused(PictureScan.choose(listOf(shop, "WIFI:S:home;;"), PictureScan.Mode.TOTP)))
    assertEquals(PictureScan.NONE_FOR_EXPORT, refused(PictureScan.choose(listOf(totp, other), PictureScan.Mode.EXPORT)))
  }

  @Test fun anInvalidOtpauthQrIsStillTheOneTheParseRefuses() {
    val hotp = "otpauth://hotp/Acme?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&counter=1"
    val o = PictureScan.choose(listOf(shop, hotp), PictureScan.Mode.TOTP)
    assertEquals("Counter-based codes are not supported", Otp.refusal(found(o)))
  }

  @Test fun schemesAreTellApart() {
    assertTrue(PictureScan.isTotpQr(totp))
    assertTrue(PictureScan.isTotpQr("OTPAUTH://totp/x?secret=AAAA"))
    assertFalse(PictureScan.isTotpQr(export))
    assertTrue(PictureScan.isExportQr(export))
    assertFalse(PictureScan.isExportQr(totp))
    assertFalse(PictureScan.isTotpQr(shop))
    assertFalse(PictureScan.isTotpQr("otpauth"))
    assertFalse(PictureScan.isTotpQr(":otpauth"))
  }

  @Test fun outcomesNeverPrintTheSecret() {
    assertFalse(PictureScan.choose(listOf(totp), PictureScan.Mode.TOTP).toString().contains("GEZDG"))
    assertFalse(PictureScan.choose(listOf(shop), PictureScan.Mode.TOTP).toString().contains("shop"))
  }

  @Test fun smallPicturesAreDecodedWhole() {
    assertEquals(1, PictureScan.sampleSize(1080, 2048))
    assertEquals(1, PictureScan.sampleSize(2048, 2048))
    assertEquals(1, PictureScan.sampleSize(1, 1))
  }

  @Test fun largePicturesAreDownsampledWithinBothBounds() {
    // A 1440 x 3200 screenshot is over the side bound; a 12 MP photo is over the pixel bound.
    assertEquals(2, PictureScan.sampleSize(1440, 3200))
    assertEquals(2, PictureScan.sampleSize(4000, 3000))
    assertEquals(4, PictureScan.sampleSize(8000, 6000))
    for ((w, h) in listOf(1440 to 3200, 4000 to 3000, 8000 to 6000, 2049 to 2049, 2560 to 100, 2561 to 100, 12000 to 9000)) {
      val s = PictureScan.sampleSize(w, h)!!
      val sw = (w + s - 1) / s
      val sh = (h + s - 1) / s
      assertTrue("$w x $h / $s", sw <= PictureScan.MAX_SIDE && sh <= PictureScan.MAX_SIDE && sw.toLong() * sh <= PictureScan.MAX_PIXELS)
      assertTrue("power of two", s and (s - 1) == 0)
      if (s > 1) {
        val half = s / 2
        val hw = (w + half - 1) / half
        val hh = (h + half - 1) / half
        assertFalse("smallest step for $w x $h", hw <= PictureScan.MAX_SIDE && hh <= PictureScan.MAX_SIDE && hw.toLong() * hh <= PictureScan.MAX_PIXELS)
      }
    }
  }

  @Test fun sizesThatAreNotPicturesAreRefused() {
    assertNull(PictureScan.sampleSize(0, 100))
    assertNull(PictureScan.sampleSize(100, -1))
    assertNull(PictureScan.sampleSize(Int.MAX_VALUE, Int.MAX_VALUE))
    assertNull(PictureScan.sampleSize(20_000, 20_000))
    // A thin strip too long even at the largest step.
    assertNull(PictureScan.sampleSize(1_000_000, 1))
  }

  @Test fun readCappedKeepsAFileAtTheCap() {
    val bytes = ByteArray(1000) { it.toByte() }
    assertArrayEquals(bytes, PictureScan.readCapped(ByteArrayInputStream(bytes), cap = 1000))
    assertArrayEquals(ByteArray(0), PictureScan.readCapped(ByteArrayInputStream(ByteArray(0)), cap = 1000))
  }

  @Test fun readCappedRefusesOneByteOverWithoutReadingToTheEnd() {
    var read = 0L
    val endless = object : InputStream() {
      override fun read(): Int = 7.also { read++ }
      override fun read(b: ByteArray, off: Int, len: Int): Int {
        b.fill(7, off, off + len)
        read += len
        return len
      }
    }
    assertNull(PictureScan.readCapped(endless, cap = 200_000))
    assertTrue("stops just past the cap", read <= 200_001)
    assertNull(PictureScan.readCapped(ByteArrayInputStream(ByteArray(1001)), cap = 1000))
  }

  @Test fun readCappedHandlesShortReads() {
    val bytes = ByteArray(150_000) { (it % 251).toByte() }
    val trickle = object : InputStream() {
      private var at = 0
      override fun read(): Int = if (at < bytes.size) bytes[at++].toInt() and 0xff else -1
      override fun read(b: ByteArray, off: Int, len: Int): Int {
        if (at >= bytes.size) return -1
        val n = minOf(len, 777, bytes.size - at)
        System.arraycopy(bytes, at, b, off, n)
        at += n
        return n
      }
    }
    assertArrayEquals(bytes, PictureScan.readCapped(trickle, cap = PictureScan.MAX_BYTES))
  }

  @Test fun theNoticeNamesTheScreenshot() {
    assertEquals("Delete the screenshot from your gallery; it holds the code's secret.", PictureScan.DELETE_SCREENSHOT)
  }
}
