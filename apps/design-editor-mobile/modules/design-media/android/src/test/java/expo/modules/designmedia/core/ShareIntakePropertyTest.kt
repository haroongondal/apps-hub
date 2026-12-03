package expo.modules.designmedia.core

import java.io.ByteArrayOutputStream
import java.io.InputStream
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

/**
 * Seeded property tests over the share intake's rules (pictures and videos, and design files): which addresses are read, the item cap,
 * the byte cap, the batch sweep and the "same share rebuilt after a kill" record. Each case prints its seed on failure.
 */
class ShareIntakePropertyTest {
  private class Rng(seed: Long) {
    private var s = seed xor 0x2545F4914F6CDD1DL
    fun next(): Long {
      s = s xor (s shl 13); s = s xor (s ushr 7); s = s xor (s shl 17)
      return s
    }
    fun int(n: Int) = ((next() ushr 1) % n).toInt()
    fun chance(p: Int) = int(100) < p
    fun <T> pick(xs: List<T>) = xs[int(xs.size)]
  }

  private val ownPackage = "com.haroon.designeditor"
  private val own = setOf("com.haroon.designeditor.fileprovider", "com.haroon.designeditor.applink")
  private val aliases = mapOf("sneaky.alias" to ownPackage, "media" to "com.android.providers.media")
  private fun isOwn(a: String) = isOwnAuthority(a, own, { aliases[it] }, ownPackage)

  private val pieces = listOf(
    "content://", "CONTENT://", "file://", "http://", "media", "com.haroon.designeditor.fileprovider", "COM.HAROON.DESIGNEDITOR.APPLINK",
    "sneaky.alias", "@", ":", "%2E", "/", "?", "#", "x", "external", "1", ".", "-", "_", " ", "İ", "",
  )
  private fun address(r: Rng) = (0..r.int(5)).joinToString("") { r.pick(pieces) }

  @Test fun onlyForeignContentAddressesAreReadOnceEachAndNeverMoreThanTheCap() {
    for (seed in 1L..3000L) {
      val r = Rng(seed)
      val uris = (0 until r.int(40)).map { if (r.chance(40)) "content://media/external/${r.int(30)}" else address(r) }
      val got = acceptShareUris(uris, isOwn = ::isOwn)
      val distinct = uris.distinct()
      fun check(ok: Boolean, what: String) {
        if (!ok) fail("seed=$seed: $what\nuris=$uris\ngot=$got")
      }
      check(got.keep.size <= SHARE_MAX_ITEMS, "over the cap")
      check(got.keep.distinct() == got.keep, "an address twice")
      check(got.keep.size + got.overCap + got.blocked == distinct.size, "an address neither kept, over the cap nor blocked")
      check(distinct.filter { it in got.keep } == got.keep, "the order changed")
      for (u in got.keep) {
        val a = contentAuthority(u)
        check(a != null && !isOwn(a), "read $u")
        check(a!!.all { it.isLetterOrDigit() && it.code < 128 || it in "._-" }, "authority $a has other characters")
      }
      check(got.overCap == 0 || got.keep.size == SHARE_MAX_ITEMS, "over the cap counted while there was room")
    }
  }

  @Test fun aDesignIsReadOnlyFromAForeignContentAddressOnSendOrView() {
    val actions = listOf("android.intent.action.SEND", "android.intent.action.VIEW", "android.intent.action.EDIT", null)
    for (seed in 1L..3000L) {
      val r = Rng(seed)
      val action = r.pick(actions)
      val data = address(r)
      val stream = address(r)
      val got = designSource(action, data, stream, ::isOwn)
      if (got != null) {
        val want = if (action == "android.intent.action.VIEW") data else stream
        assertEquals("seed=$seed", want, got)
        assertTrue("seed=$seed", action == "android.intent.action.VIEW" || action == "android.intent.action.SEND")
        val a = contentAuthority(got)
        assertTrue("seed=$seed $got", a != null && !isOwn(a))
      }
    }
  }

  // A stream that hands out random chunk sizes: the copy is exact under the cap and stops before writing past it.
  private class Chunked(val total: Long, val r: Rng) : InputStream() {
    var left = total
    override fun read(): Int = if (left-- > 0) 7 else -1
    override fun read(b: ByteArray, off: Int, len: Int): Int {
      if (left <= 0) return -1
      val n = minOf(len.toLong(), left, (1 + r.int(70_000)).toLong()).toInt()
      left -= n
      return n
    }
  }

  @Test fun aCopyIsExactUnderTheCapAndNeverWritesPastIt() {
    for (seed in 1L..300L) {
      val r = Rng(seed)
      val cap = 1L + r.int(300_000)
      val size = (cap + r.int(200_000) - 100_000).coerceAtLeast(0)
      val out = ByteArrayOutputStream()
      val result = runCatching { copyCapped(Chunked(size, r), out, cap) }
      if (size <= cap) assertEquals("seed=$seed", size, result.getOrThrow()) else assertTrue("seed=$seed", result.exceptionOrNull() is ShareTooBig)
      assertTrue("seed=$seed wrote ${out.size()} with a cap of $cap", out.size() <= cap && out.size() <= size)
      if (size <= cap) assertEquals(size, out.size().toLong())
      result.exceptionOrNull()?.let { assertEquals("too_big", problemOf(it)) }
    }
  }

  @Test fun theSweepTakesOnlyNumberedBatchesOlderThanAWeekOrADayAhead() {
    val day = 24L * 60 * 60 * 1000
    for (seed in 1L..2000L) {
      val r = Rng(seed)
      val now = 1_800_000_000_000L + r.int(1_000_000)
      val names = (0 until r.int(12)).map {
        when (r.int(4)) {
          0 -> (now - r.int(10) * day - r.int(1000)).toString()
          1 -> (now + r.int(3) * day + r.int(1000)).toString()
          2 -> r.pick(listOf("x", "", "12a", "-", "..", "a.part"))
          else -> (now - SHARE_KEEP_MS + r.int(3) - 1).toString()
        }
      }
      val gone = expiredBatches(names, now)
      for (n in names) {
        val at = n.toLongOrNull()
        val want = at != null && (now - at > SHARE_KEEP_MS || at - now > SHARE_AHEAD_MS)
        assertEquals("seed=$seed $n", want, n in gone)
      }
    }
  }

  @Test fun theSameShareIsTakenOnceWithinADayAndAnyOtherShareIsNew() {
    for (seed in 1L..2000L) {
      val r = Rng(seed)
      val uris = (0 until 1 + r.int(4)).map { "content://media/${r.int(5)}" }
      val at = 1_800_000_000_000L
      val later = at + r.int(3) * SHARE_REPEAT_MS / 2 + r.int(3) - 1 - (if (r.chance(10)) SHARE_REPEAT_MS else 0)
      val other = if (r.chance(50)) uris else uris.reversed() + (if (r.chance(50)) listOf("content://media/9") else emptyList())
      val want = other == uris && later - at in 0..SHARE_REPEAT_MS
      assertEquals("seed=$seed", want, alreadyTaken(shareRecord(uris, at), other, later))
      assertEquals(false, alreadyTaken(null, uris, later))
      assertEquals(false, alreadyTaken("garbage\n" + uris.joinToString("\n"), uris, later))
    }
  }
}
