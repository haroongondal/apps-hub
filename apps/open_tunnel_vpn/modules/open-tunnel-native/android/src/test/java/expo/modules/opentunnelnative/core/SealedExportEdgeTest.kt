package expo.modules.opentunnelnative.core

import java.nio.ByteBuffer
import java.nio.charset.CharacterCodingException
import java.nio.charset.StandardCharsets
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

/** Boundaries of the sealed settings file: the 1 MiB cap, the iteration bounds, and how each header byte fails. */
class SealedExportEdgeTest {

  private val pass = "correct horse battery".toCharArray()
  private val fast = 1_000
  private val overhead = SealedExport.HEADER_BYTES + SealedExport.TAG_BITS / 8

  @Test
  fun theLargestPlaintextFillsExactlyOneMebibyteAndOneMoreByteIsRefused() {
    val largest = ByteArray(SealedExport.MAX_FILE_BYTES - overhead) { (it % 251).toByte() }
    val file = SealedExport.seal(largest, pass, iterations = fast)
    assertEquals(SealedExport.MAX_FILE_BYTES, file.size)
    val opened = SealedExport.open(file, pass, minIterations = fast) as SealedExport.Opened.Ok
    assertArrayEquals(largest, opened.plaintext)
    try {
      SealedExport.seal(ByteArray(largest.size + 1), pass, iterations = fast)
      fail("a file over 1 MiB was sealed")
    } catch (_: IllegalArgumentException) {
      // expected
    }
  }

  @Test
  fun anEmptyPlaintextRoundTripsAndTheSmallestFileIsTheHeaderPlusTheTag() {
    val file = SealedExport.seal(ByteArray(0), pass, iterations = fast)
    assertEquals(overhead, file.size)
    assertEquals(0, (SealedExport.open(file, pass, minIterations = fast) as SealedExport.Opened.Ok).plaintext.size)
    assertSame(SealedExport.Opened.Damaged, SealedExport.open(file.copyOf(overhead - 1), pass, minIterations = fast))
  }

  @Test
  fun iterationsOutsideTheBoundsAreNeverUsedToSeal() {
    for (iterations in listOf(0, -1, SealedExport.MAX_ITERATIONS + 1, Int.MIN_VALUE)) {
      try {
        SealedExport.seal(ByteArray(1), pass, iterations = iterations)
        fail("sealed with $iterations iterations")
      } catch (_: IllegalArgumentException) {
        // expected
      }
    }
  }

  @Test
  fun aNegativeIterationCountInTheHeaderIsDamagedNotAHang() {
    val file = SealedExport.seal(ByteArray(4), pass, iterations = fast)
    val negative = file.copyOf().also { ByteBuffer.wrap(it).putInt(10, -1) }
    assertSame(SealedExport.Opened.Damaged, SealedExport.open(negative, pass, minIterations = fast))
    val exactlyMax = file.copyOf().also { ByteBuffer.wrap(it).putInt(10, SealedExport.MAX_ITERATIONS) }
    assertTrue(SealedExport.inspect(exactlyMax, minIterations = fast) is SealedExport.Inspected.Ok)
  }

  @Test
  fun aChangedSaltNonceOrIterationCountFailsTheTagLikeAWrongPassphrase() {
    val file = SealedExport.seal("{}".toByteArray(), pass, iterations = fast)
    val changes = mapOf(
      "salt" to file.copyOf().also { it[15] = (it[15].toInt() xor 1).toByte() },
      "nonce" to file.copyOf().also { it[32] = (it[32].toInt() xor 1).toByte() },
      "iterations" to file.copyOf().also { ByteBuffer.wrap(it).putInt(10, fast + 1) },
      "tag" to file.copyOf().also { it[it.size - 1] = (it[it.size - 1].toInt() xor 1).toByte() },
    )
    for ((what, changed) in changes) {
      assertSame(what, SealedExport.Opened.WrongPassphraseOrChanged, SealedExport.open(changed, pass, minIterations = fast))
    }
    // The magic and the version are read before any key work.
    assertSame(SealedExport.Opened.NotThisFormat, SealedExport.open(file.copyOf().also { it[0] = 'X'.code.toByte() }, pass, minIterations = fast))
    assertTrue(SealedExport.open(file.copyOf().also { it[8] = 9 }, pass, minIterations = fast) is SealedExport.Opened.Newer)
  }

  @Test
  fun anOldFileWithFewerIterationsIsRefusedByTheAppDefault() {
    val weak = SealedExport.seal("{}".toByteArray(), pass, iterations = SealedExport.ITERATIONS - 1)
    assertSame(SealedExport.Inspected.Damaged, SealedExport.inspect(weak))
  }

  @Test
  fun emojiPassphrasesRoundTripAndNormalisationIsNotGuessed() {
    val emoji = "🔐🔐🔐🔐🔐🔐".toCharArray() // 6 emoji are 12 UTF-16 units: enough for Kotlin's length check
    val file = SealedExport.seal("{}".toByteArray(), emoji, iterations = fast)
    assertTrue(SealedExport.open(file, "🔐🔐🔐🔐🔐🔐".toCharArray(), minIterations = fast) is SealedExport.Opened.Ok)
    // NFC and NFD spellings are different bytes, so a different key: the passphrase is used exactly as typed.
    val nfc = "café café café".toCharArray()
    val nfd = "café café café".toCharArray()
    val sealed = SealedExport.seal("{}".toByteArray(), nfc, iterations = fast)
    assertSame(SealedExport.Opened.WrongPassphraseOrChanged, SealedExport.open(sealed, nfd, minIterations = fast))
    assertTrue(SealedExport.open(sealed, "café café café".toCharArray(), minIterations = fast) is SealedExport.Opened.Ok)
    assertEquals(17, String(nfc).toByteArray(StandardCharsets.UTF_8).size)
  }

  // Ruling: a lone UTF-16 surrogate has no UTF-8 form, so the codec throws instead of deriving a key from replaced bytes;
  // the module's saveSealedExport and openSealedImport catch it and reject with a typed error.
  @Test
  fun aLoneSurrogateInThePassphraseThrowsInsteadOfSealingWithReplacedBytes() {
    try {
      SealedExport.seal("{}".toByteArray(), "twelve chars\uD800".toCharArray(), iterations = fast)
      fail("a lone surrogate sealed a file")
    } catch (_: CharacterCodingException) {
      // expected
    }
  }
}
