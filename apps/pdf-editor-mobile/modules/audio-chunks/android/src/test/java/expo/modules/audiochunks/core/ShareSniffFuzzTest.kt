package expo.modules.audiochunks.core

import java.util.Random
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

// Fuzzing what another app's share hands Nexus, with a fixed seed: the first bytes of a file (real magic numbers flipped,
// cut and spliced, and random bytes) and the file's name. Nothing throws, every kind is one the JS side knows, the kind
// depends only on the bytes the share copies first, and a name is plain, short and has no folders in it. (A name is only
// shown: the copy is stored under a number, so ". .x" coming out as ".x" is harmless.)
class ShareSniffFuzzTest {
  // `Sniffed` in src/nexus/share-intake.ts: parseInbox turns any other word into "unknown".
  private val known = setOf("pdf", "jpeg", "png", "webp", "heic", "gif", "ogg", "mp3", "wav", "flac", "mp4", "webm", "3gp", "amr", "aac", "unknown")
  private fun l1(s: String) = s.toByteArray(Charsets.ISO_8859_1)
  private val seeds = listOf(
    l1("%PDF-1.7\n"), byteArrayOf(-1, -40, -1, -32), byteArrayOf(-119, 80, 78, 71, 13, 10, 26, 10), l1("RIFF\u0010\u0000\u0000\u0000WEBPVP8 "),
    l1("RIFF\u0010\u0000\u0000\u0000WAVEfmt "), l1("GIF89a"), l1("OggS\u0000\u0002"), l1("fLaC"), l1("#!AMR\n"), byteArrayOf(0x1A, 0x45, -33, -93),
    l1("ID3\u0004"), byteArrayOf(-1, -5, -112, 100), byteArrayOf(-1, -15, 80, -128), l1("\u0000\u0000\u0000\u0020ftypM4A "), l1("\u0000\u0000\u0000\u0018ftypheic"),
    l1("\u0000\u0000\u0000\u0018ftyp3gp4"), l1("\u0000\u0000\u0000\u0018ftypqt  "), ByteArray(0),
  )

  @Test
  fun anyFirstBytesSniffToAKnownKindThatOnlyTheHeadDecides() {
    val r = Random(0x5aL)
    repeat(30_000) { k ->
      var b = seeds[r.nextInt(seeds.size)]
      repeat(r.nextInt(4)) {
        val i = r.nextInt(b.size + 1)
        b = when (r.nextInt(5)) {
          0 -> if (b.isEmpty()) b else b.copyOf().also { c -> c[minOf(i, c.size - 1)] = (c[minOf(i, c.size - 1)].toInt() xor (1 shl r.nextInt(8))).toByte() }
          1 -> b.copyOfRange(0, i)
          2 -> b.copyOfRange(0, i) + seeds[r.nextInt(seeds.size)] + b.copyOfRange(i, b.size)
          3 -> b + ByteArray(r.nextInt(48)).also(r::nextBytes)
          else -> ByteArray(r.nextInt(40)).also(r::nextBytes)
        }
      }
      val label = "#$k ${b.joinToString(",")}"
      val kind = ShareRules.sniff(b)
      assertTrue("$label: $kind", kind in known)
      // the share reads HEAD_BYTES of each file before it decides
      if (b.size > ShareRules.HEAD_BYTES) assertEquals(label, kind, ShareRules.sniff(b.copyOf(ShareRules.HEAD_BYTES)))
    }
  }

  @Test
  fun anyNameBecomesAPlainShortNameWithNoFolder() {
    val r = Random(0x7eL)
    val parts = listOf("a", "scan.pdf", ".", "..", "/", "\\", " ", "\u0000", "\u0007", "\u0085", "\u202e", "\u2066", "\u2069", "ملف", "فائل", "😀", "\ud83d", "x".repeat(130), "\n", "\t")
    repeat(20_000) { k ->
      val raw = if (r.nextInt(20) == 0) null else List(r.nextInt(8)) { parts[r.nextInt(parts.size)] }.joinToString("")
      val name = ShareRules.displayName(raw)
      val label = "#$k ${raw?.map { it.code }}"
      assertTrue(label, name.isNotBlank())
      assertTrue(label, name.codePointCount(0, name.length) <= 120)
      assertFalse(label, name.any { Character.isISOControl(it) || it in '\u202a'..'\u202e' || it in '\u2066'..'\u2069' || it == '/' || it == '\\' })
    }
  }
}
