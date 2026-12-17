package expo.modules.audiochunks.core

import java.io.InputStream
import java.io.OutputStream
import org.junit.Assert.assertEquals
import org.junit.Assert.fail
import org.junit.Test

/**
 * Seeded property test over a share's caps, through the same loop ShareInbox runs (ShareRules.copyEach with copyCapped):
 * at most 10 items, 100 MB a file, 250 MB a share, and the reason a file is refused. Each case prints its seed.
 */
class ShareCapsPropertyTest {
  private class Rng(seed: Long) {
    private var s = seed * -0x61c8864680b583ebL + 0x2545F4914F6CDD1DL
    fun next(): Long {
      s = s xor (s shl 13); s = s xor (s ushr 7); s = s xor (s shl 17)
      return s
    }
    fun int(n: Int) = ((next() ushr 1) % n).toInt()
    fun long(n: Long) = (next() ushr 1) % n
    fun chance(p: Int) = int(100) < p
  }

  private val mb = 1024L * 1024
  private val item = ShareRules.MAX_ITEM_BYTES
  private val share = ShareRules.MAX_SHARE_BYTES

  // A sending app's stream: `size` bytes in reads of random length, never more than asked for.
  private class Source(var left: Long, val r: Rng) : InputStream() {
    override fun read(): Int = if (left-- > 0) 1 else -1
    override fun read(b: ByteArray, off: Int, len: Int): Int {
      if (left <= 0) return -1
      val n = if (r.chance(90)) minOf(len.toLong(), left) else minOf(1L + r.int(len), left)
      left -= n
      return n.toInt()
    }
  }

  private class Counting : OutputStream() {
    var n = 0L
    override fun write(b: Int) { n++ }
    override fun write(b: ByteArray, off: Int, len: Int) { n += len }
  }

  private data class Item(val refusedFirst: String?, val size: Long, val reported: Long?)
  private data class Entry(val size: Long, val refused: String?, val written: Long, val cap: Long)

  private fun size(r: Rng): Long = when (r.int(8)) {
    0 -> 0L
    1 -> 1L + r.int(1000)
    2 -> item - 1 + r.int(3)
    3 -> item + 1 + r.long(30 * mb)
    4 -> 40 * mb + r.long(30 * mb)
    5 -> 25 * mb + r.int(3) - 1
    6 -> 50 * mb + r.int(3) - 1
    else -> r.long(item)
  }

  private fun items(r: Rng): List<Item> = (0 until r.int(13)).map {
    val refused = if (r.chance(12)) (if (r.chance(50)) "not-allowed" else "unreadable") else null
    val size = size(r)
    // Most apps report the real size; some report none, and a few report a wrong one.
    val reported = when (r.int(10)) {
      in 0..5 -> size
      6, 7 -> null
      8 -> r.long(2 * item)
      else -> -1L
    }.takeIf { it == null || it >= 0 }
    Item(refused, size, reported)
  }

  @Test fun everyShareKeepsTheItemFileAndShareCapsAndNamesTheRightReason() {
    for (seed in 1L..400L) {
      val r = Rng(seed)
      val items = items(r)
      val calls = mutableListOf<Int>()
      val got = ShareRules.copyEach(items, sizeOf = { e: Entry -> e.size }) { i, it, cap ->
        calls += i
        if (it.refusedFirst != null) return@copyEach Entry(0, it.refusedFirst, 0, cap)
        val out = Counting()
        val n = ShareRules.copyCapped(Source(it.size, r), out, cap)
        if (n < 0) Entry(0, ShareRules.tooBigReason(cap, it.reported), out.n, cap) else Entry(n, null, out.n, cap)
      }
      fun check(ok: Boolean, what: String) {
        if (!ok) fail("seed=$seed: $what\nitems=$items\ngot=$got")
      }
      if (items.size > ShareRules.MAX_ITEMS) {
        check(got.isEmpty() && calls.isEmpty(), "a share of ${items.size} items copied something")
        continue
      }
      check(calls == items.indices.toList(), "items copied out of order or twice: $calls")
      var kept = 0L
      items.zip(got).forEachIndexed { i, (it, e) ->
        val cap = minOf(item, share - kept)
        check(e.cap == cap, "item $i had cap ${e.cap}, want $cap")
        check(e.written <= e.cap, "item $i wrote ${e.written} past its cap ${e.cap}")
        when {
          it.refusedFirst != null -> check(e.refused == it.refusedFirst && e.size == 0L && e.written == 0L, "item $i refused before copying")
          it.size <= cap -> check(e.refused == null && e.size == it.size && e.written == it.size, "item $i fits ($cap) but was ${e.refused}")
          else -> {
            check(e.size == 0L, "item $i over its cap kept ${e.size}")
            val want = if (it.reported != null && it.reported > item || cap == item) "too-big" else "share-too-big"
            check(e.refused == want, "item $i is ${e.refused}, want $want (size ${it.size}, cap $cap, reported ${it.reported})")
            if (it.size <= item && (it.reported == null || it.reported <= item)) check(e.refused == "share-too-big", "item $i fits 100 MB but was called too big")
          }
        }
        kept += e.size
        check(kept <= share, "the share kept $kept, over 250 MB")
      }
    }
  }

  @Test fun tenItemsAreTakenAndElevenAreNot() {
    val ten = List(10) { Item(null, 1, 1) }
    assertEquals(10, ShareRules.copyEach(ten, sizeOf = { it: Long -> it }) { _, it, _ -> it.size }.size)
    var called = false
    assertEquals(emptyList<Long>(), ShareRules.copyEach(ten + ten.first(), sizeOf = { it: Long -> it }) { _, _, _ -> called = true; 1L })
    assertEquals(false, called)
  }

  @Test fun threeFilesOf100MbLeaveTheThirdOnly50Mb() {
    val caps = ShareRules.copyEach(List(4) { 100 * mb }, sizeOf = { it: Pair<Long, Long> -> it.first }) { _, size, cap ->
      (if (size <= cap) size else 0L) to cap
    }
    assertEquals(listOf(item, item, 50 * mb, 50 * mb), caps.map { it.second })
    assertEquals(listOf(item, item, 0L, 0L), caps.map { it.first })
  }
}
