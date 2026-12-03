package expo.modules.designmedia.core

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

// files/reel-beats.txt: a song is decoded once; its address never lands in the file; a bad line is skipped.
class BeatCacheTest {
  private val grid = BeatGrid(128.0, doubleArrayOf(0.25, 0.719, 1.188), 2, 0.8123, 31.5)

  @Test fun roundTripsGridsAndSongsWithNoBeat() {
    val a = BeatCache.key("content://media/external/audio/media/7", 4_000_000, 1_700_000_000_000)
    val b = BeatCache.key("file:///data/user/0/x/files/songs/rain.mp3", 12, 3)
    assertEquals(32, a.length)
    assertFalse(BeatCache.encode(linkedMapOf(a to grid)).contains("content://"))
    val rows = BeatCache.decode(BeatCache.encode(linkedMapOf(a to grid, b to null)))
    assertEquals(listOf(a, b), rows.keys.toList())
    val g = rows.getValue(a)!!
    assertEquals(128.0, g.bpm, 1e-9); assertEquals(2, g.downbeat); assertEquals(0.812, g.confidence, 1e-9); assertEquals(31.5, g.bestStartS, 1e-9)
    assertArrayEquals(doubleArrayOf(0.25, 0.719, 1.188), g.beats, 1e-9)
    assertTrue(rows.containsKey(b)); assertNull(rows[b])
    // A changed file is a new key.
    assertTrue(a != BeatCache.key("content://media/external/audio/media/7", 4_000_001, 1_700_000_000_000))
  }

  @Test fun badLinesAreSkippedAndOnlyTheNewestFortyKept() {
    val k = "0123456789abcdef0123456789abcdef"
    val text = listOf(
      "$k 999 0 0.5 1 0.1,0.2", "$k 120 7 0.5 1 0.1,0.2", "$k 120 0 2 1 0.1", "$k 120 0 0.5 1 0.3,0.2", "$k 120 0 0.5 1 NaN",
      "ZZZ 120 0 0.5 1 0.1", "$k 120 0 0.5 -1 0.1", "\u0000", "",
    ).joinToString("\n")
    assertTrue(BeatCache.decode(text).isEmpty())
    var rows = LinkedHashMap<String, BeatGrid?>()
    for (i in 0 until 50) rows = BeatCache.put(rows, BeatCache.key("s$i", 1, 1), null)
    assertEquals(BeatCache.MAX, rows.size)
    assertEquals(BeatCache.key("s10", 1, 1), rows.keys.first())
    rows = BeatCache.put(rows, BeatCache.key("s10", 1, 1), grid)
    assertEquals(BeatCache.key("s10", 1, 1), rows.keys.last())
  }
}
