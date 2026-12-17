package expo.modules.opentunnelnative.core

import java.nio.ByteBuffer
import java.nio.charset.StandardCharsets
import javax.crypto.SecretKeyFactory
import javax.crypto.spec.PBEKeySpec
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

class SealedExportTest {

  private val passphrase = "correct horse battery".toCharArray()
  private val plaintext = """{"kind":"tunnelwall-settings","schema":1,"settings":{"killSwitchEnabled":false}}"""
    .toByteArray(StandardCharsets.UTF_8)

  // Fast files for the tests that open many times; the real iteration count is checked once below.
  private val fast = 1_000

  private fun sealFast(text: ByteArray = plaintext, pass: CharArray = passphrase): ByteArray =
    SealedExport.seal(text, pass, iterations = fast)

  private fun openFast(file: ByteArray, pass: CharArray = passphrase): SealedExport.Opened =
    SealedExport.open(file, pass, minIterations = fast)

  private fun hex(bytes: ByteArray): String = bytes.joinToString("") { "%02x".format(it) }

  @Test
  fun aFileWrittenWithTheRealParametersOpensWithTheSamePassphrase() {
    val file = SealedExport.seal(plaintext, passphrase)
    val opened = SealedExport.open(file, "correct horse battery".toCharArray())
    assertTrue(opened is SealedExport.Opened.Ok)
    assertArrayEquals(plaintext, (opened as SealedExport.Opened.Ok).plaintext)
  }

  @Test
  fun theHeaderStoresFormatVersionKdfIterationsSaltAndNonce() {
    var next = 0
    val file = SealedExport.seal(plaintext, passphrase, random = { bytes -> for (i in bytes.indices) bytes[i] = (next++).toByte() })
    assertArrayEquals("TWSEALED".toByteArray(StandardCharsets.US_ASCII), file.copyOfRange(0, 8))
    val header = ByteBuffer.wrap(file, 8, SealedExport.HEADER_BYTES - 8)
    assertEquals(1, header.get().toInt())
    assertEquals(SealedExport.KDF_PBKDF2_SHA256, header.get().toInt())
    assertEquals(600_000, header.int)
    assertEquals(16, header.get().toInt())
    val salt = ByteArray(16).also { header.get(it) }
    assertEquals(12, header.get().toInt())
    val nonce = ByteArray(12).also { header.get(it) }
    assertArrayEquals(ByteArray(16) { it.toByte() }, salt)
    assertArrayEquals(ByteArray(12) { (16 + it).toByte() }, nonce)
    assertEquals(44, SealedExport.HEADER_BYTES)
    // Ciphertext plus the 16-byte GCM tag, and the plaintext is not readable in the file.
    assertEquals(SealedExport.HEADER_BYTES + plaintext.size + 16, file.size)
    assertFalse(String(file, StandardCharsets.ISO_8859_1).contains("tunnelwall-settings"))
    val inspected = SealedExport.inspect(file) as SealedExport.Inspected.Ok
    assertEquals(600_000, inspected.header.iterations)
    assertArrayEquals(salt, inspected.header.salt)
    assertArrayEquals(nonce, inspected.header.nonce)
  }

  @Test
  fun eachFileGetsAFreshSaltAndNonce() {
    val a = sealFast()
    val b = sealFast()
    assertFalse(a.copyOfRange(15, 31).contentEquals(b.copyOfRange(15, 31)))
    assertFalse(a.copyOfRange(32, 44).contentEquals(b.copyOfRange(32, 44)))
    assertFalse(a.contentEquals(b))
  }

  @Test
  fun aWrongPassphraseOpensNothing() {
    val file = sealFast()
    assertSame(SealedExport.Opened.WrongPassphraseOrChanged, openFast(file, "correct horse batterY".toCharArray()))
    assertSame(SealedExport.Opened.WrongPassphraseOrChanged, openFast(file, CharArray(0)))
  }

  @Test
  fun everyChangedByteIsRefused() {
    val file = sealFast()
    for (i in file.indices) {
      val changed = file.copyOf().also { it[i] = (it[i].toInt() xor 0x01).toByte() }
      val opened = openFast(changed)
      assertFalse("byte $i changed but the file still opened", opened is SealedExport.Opened.Ok)
    }
    // A cut file and one with a byte added are refused too.
    assertFalse(openFast(file.copyOf(file.size - 1)) is SealedExport.Opened.Ok)
    assertFalse(openFast(file + byteArrayOf(0)) is SealedExport.Opened.Ok)
  }

  @Test
  fun aChangedCiphertextByteReadsAsWrongPassphraseOrChanged() {
    val file = sealFast()
    file[SealedExport.HEADER_BYTES + 3] = (file[SealedExport.HEADER_BYTES + 3].toInt() xor 0x80).toByte()
    assertSame(SealedExport.Opened.WrongPassphraseOrChanged, openFast(file))
  }

  @Test
  fun aNewerFormatVersionIsRefusedBeforeAnyKeyWork() {
    val file = sealFast().also { it[8] = 2 }
    val opened = openFast(file)
    assertTrue(opened is SealedExport.Opened.Newer)
    assertEquals(2, (opened as SealedExport.Opened.Newer).version)
    assertTrue(SealedExport.inspect(file) is SealedExport.Inspected.Newer)
  }

  @Test
  fun anotherFileIsNotThisFormat() {
    assertSame(SealedExport.Opened.NotThisFormat, openFast("hello, this is a text file".toByteArray()))
    assertSame(SealedExport.Opened.NotThisFormat, openFast(ByteArray(0)))
    assertSame(SealedExport.Inspected.NotThisFormat, SealedExport.inspect("STRONGROOM".toByteArray()))
  }

  @Test
  fun unsafeOrBrokenHeadersAreDamaged() {
    val file = sealFast()
    // Fewer iterations than the app writes.
    assertSame(SealedExport.Inspected.Damaged, SealedExport.inspect(file))
    // Version 0, an unknown key derivation, a wrong salt length, too many iterations, a file cut inside the header.
    assertSame(SealedExport.Opened.Damaged, openFast(file.copyOf().also { it[8] = 0 }))
    assertSame(SealedExport.Opened.Damaged, openFast(file.copyOf().also { it[9] = 2 }))
    assertSame(SealedExport.Opened.Damaged, openFast(file.copyOf().also { it[14] = 8 }))
    val tooMany = file.copyOf().also { ByteBuffer.wrap(it).putInt(10, SealedExport.MAX_ITERATIONS + 1) }
    assertSame(SealedExport.Opened.Damaged, openFast(tooMany))
    assertSame(SealedExport.Opened.Damaged, openFast(file.copyOf(30)))
    assertSame(SealedExport.Opened.Damaged, openFast(file.copyOf(SealedExport.MAX_FILE_BYTES + 1)))
  }

  @Test
  fun aShortPassphraseIsNeverUsedToSeal() {
    try {
      SealedExport.seal(plaintext, "eleven char".toCharArray(), iterations = fast)
      fail("an 11-character passphrase sealed a file")
    } catch (_: IllegalArgumentException) {
      // expected
    }
    assertTrue(openFast(SealedExport.seal(plaintext, "twelve chars".toCharArray(), iterations = fast), "twelve chars".toCharArray()) is SealedExport.Opened.Ok)
  }

  @Test
  fun aNonAsciiPassphraseRoundTripsAsUtf8() {
    val urdu = "میرا پاس ورڈ بہت لمبا ہے".toCharArray()
    val file = sealFast(pass = urdu)
    assertArrayEquals(plaintext, (openFast(file, "میرا پاس ورڈ بہت لمبا ہے".toCharArray()) as SealedExport.Opened.Ok).plaintext)
  }

  @Test
  fun pbkdf2MatchesThePublishedVectorAndTheJvmProvider() {
    // RFC 7914 section 11: PBKDF2-HMAC-SHA256, P = "passwd", S = "salt", c = 1 (first 32 of the 64 bytes).
    val vector = SealedExport.pbkdf2HmacSha256("passwd".toByteArray(), "salt".toByteArray(), 1, 64)
    assertEquals(
      "55ac046e56e3089fec1691c22544b605f94185216dde0465e68b9d57c20dacbc" +
        "49ca9cccf179b645991664b39d77ef317c71b845b1e30bd509112041d3a19783",
      hex(vector),
    )
    val salt = ByteArray(16) { (it * 7).toByte() }
    val ours = SealedExport.pbkdf2HmacSha256("correct horse battery".toByteArray(), salt, 4_096, 32)
    val jvm = SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256")
      .generateSecret(PBEKeySpec("correct horse battery".toCharArray(), salt, 4_096, 256)).encoded
    assertArrayEquals(jvm, ours)
    assertNotEquals(hex(ours), hex(SealedExport.pbkdf2HmacSha256("correct horse batterz".toByteArray(), salt, 4_096, 32)))
  }
}
