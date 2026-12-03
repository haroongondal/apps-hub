package expo.modules.opentunnelnative.core

import expo.modules.opentunnelnative.HomeNowRead
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Wave 16 fuzz: TunnelWall's sealed settings file and HomeNet's home_now row. A changed byte, a cut, a splice or a wrong passphrase
 * never throws (but the codec's refusal of a lone surrogate) and never opens; only the file as sealed, under its own passphrase, gives the plaintext back. A header asking for
 * unsafe work is refused before any. The home_now reader never throws and hands JS only the three columns.
 */
class SealedExportFuzzTest {
  private val pass = "correct horse battery".toCharArray()
  private val plain = """{"kind":"tunnelwall-settings","schema":1,"settings":{"killSwitchEnabled":true}}""".toByteArray()
  private val sealed = SealedExport.seal(plain, pass, iterations = 1) { it.fill(7) }
  private val other = SealedExport.seal("x".toByteArray(), pass, iterations = 1) { it.fill(9) }

  private fun mutate(r: kotlin.random.Random, b: ByteArray): ByteArray {
    var out = b
    repeat(1 + r.nextInt(3)) {
      val at = r.nextInt(out.size + 1)
      out = when (r.nextInt(6)) {
        0 -> out.copyOf().also { if (at < it.size) it[at] = (it[at].toInt() xor (1 shl r.nextInt(8))).toByte() }
        1 -> out.copyOf(at)
        2 -> out.copyOfRange(minOf(at, out.size), out.size)
        3 -> out.copyOf(at) + other.copyOfRange(r.nextInt(other.size), other.size)
        4 -> out.copyOf(at) + ByteArray(r.nextInt(64)) { r.nextInt(256).toByte() } + out.copyOfRange(at, out.size)
        else -> out + out
      }
    }
    return out
  }

  @Test
  fun aChangedFileOrWrongPassphraseNeverThrowsAndNeverOpens() {
    LinkFuzz.cases(17_101, 3000) { r, i ->
      val file = if (i % 10 == 0) sealed.copyOf() else mutate(r, sealed)
      val key = if (r.nextInt(4) == 0) LinkFuzz.text(r, r.nextInt(30)).toCharArray() else pass.copyOf()
      when (val h = SealedExport.inspect(file, minIterations = 1)) {
        is SealedExport.Inspected.Ok -> assertTrue(h.header.iterations in 1..SealedExport.MAX_ITERATIONS && h.header.salt.size == 16 && h.header.nonce.size == 12)
        else -> Unit
      }
      // A header that asks for more than a phone should do is refused without deriving a key; only small iteration counts reach PBKDF2 here.
      val opened = if ((SealedExport.inspect(file, 1) as? SealedExport.Inspected.Ok)?.header?.iterations?.let { it > 1000 } == true) {
        SealedExport.inspect(file, SealedExport.ITERATIONS).let { assertTrue(it !is SealedExport.Inspected.Ok || it.header.iterations <= SealedExport.MAX_ITERATIONS) }
        return@cases
      } else {
        try {
          SealedExport.open(file, key, minIterations = 1)
        } catch (e: java.nio.charset.CharacterCodingException) {
          // Ruling (SealedExportEdgeTest): a lone surrogate has no UTF-8 form, so the codec throws and the module rejects with a typed error.
          assertTrue("only a passphrase with a lone surrogate throws", String(key).any { it.isSurrogate() })
          return@cases
        }
      }
      val same = file.contentEquals(sealed) && key.contentEquals(pass)
      if (opened is SealedExport.Opened.Ok) {
        assertTrue("only the file as sealed, under its passphrase, opens", same)
        assertArrayEquals(plain, opened.plaintext)
      } else {
        assertTrue("the sealed file under its passphrase opens", !same)
      }
    }
  }

  @Test
  fun anyHeaderIsInspectedWithoutThrowingAndUnsafeWorkIsRefused() {
    LinkFuzz.cases(17_102, 5000) { r, _ ->
      val file = ByteArray(r.nextInt(120)) { r.nextInt(256).toByte() }.also { if (r.nextBoolean() && it.size >= 8) SealedExport.MAGIC.copyInto(it) }
      if (r.nextBoolean() && file.size > 13) { file[8] = 1; file[9] = 1 }
      when (val h = SealedExport.inspect(file)) {
        is SealedExport.Inspected.Ok -> assertTrue(h.header.iterations in SealedExport.ITERATIONS..SealedExport.MAX_ITERATIONS)
        is SealedExport.Inspected.Newer -> assertTrue(h.version > SealedExport.FORMAT_VERSION)
        else -> Unit
      }
    }
  }

  @Test
  fun theHomeNowReaderNeverThrowsAndHandsOnlyItsThreeColumns() {
    val good = mapOf<String, Any?>("on_home" to 1L, "since" to 1796180000000L, "checked_at" to 1796184000000L)
    LinkFuzz.cases(17_103, 3000) { r, _ ->
      val row = if (r.nextInt(10) == 0) null else LinkFuzz.row(r, LinkFuzz.row(r, good))
      val trusted = r.nextInt(5) != 0
      var asked = false
      val got = HomeNowRead.read({ if (r.nextInt(50) == 0) throw SecurityException("no") else trusted }) { asked = true; if (r.nextInt(50) == 0) throw IllegalStateException("gone") else row }
      if (!trusted) assertTrue("an untrusted provider is never queried", !asked)
      if (got == null) return@cases
      assertEquals(HomeNowRead.COLUMNS, got.keys.toList())
      // The glue puts only whole numbers (Long) or null in the row; any Long reaches JS as it is.
      for (c in HomeNowRead.COLUMNS) if (row!![c] is Long) assertEquals(row[c], got[c])
    }
  }
}
