package expo.modules.inflowcore.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

// Schema v12: the saved search text is folded again with the 2026-12-02 rules, in batches, and a kill resumes where it stopped.
class SearchRefoldTest {
  private class Memory : RefoldStore {
    val meta = mutableMapOf<String, String>()
    val rows = sortedMapOf<Long, String>()
    var failAfterWrites = Int.MAX_VALUE
    var writes = 0

    override fun meta(key: String) = meta[key]
    override fun setMeta(key: String, value: String) { meta[key] = value }
    override fun deleteMeta(key: String) { meta.remove(key) }
    // A rolled-back transaction leaves rows and meta as they were.
    override fun <T> inTransaction(block: () -> T): T {
      val m = HashMap(meta); val r = HashMap(rows)
      try { return block() } catch (e: Exception) { meta.clear(); meta.putAll(m); rows.clear(); rows.putAll(r); throw e }
    }
    override fun searchRows(afterId: Long, limit: Int) = rows.tailMap(afterId + 1).entries.take(limit).map { it.key to it.value }
    override fun setSearch(id: Long, search: String) {
      if (++writes > failAfterWrites) throw IllegalStateException("killed")
      rows[id] = search
    }
  }

  // Text as the older fold saved it: Arabic heh, teh marbuta, alef maksura, Urdu digits and a soft hyphen still in it.
  private val oldMadrasa = "مدرسة"
  private val oldAli = "على"
  private val oldInvoice = "invoice ۲۲۳۱"

  private fun store(n: Int) = Memory().apply {
    for (i in 1..n) rows[i.toLong()] = listOf(oldMadrasa, oldAli, oldInvoice, "bank alfalah", "park­ing")[i % 5]
    meta[SearchRefold.CURSOR_KEY] = "0"
  }

  @Test fun everyRowIsFoldedAgainAndTheMarkerGoesWhenDone() {
    val s = store(12)
    val job = SearchRefold(s)
    while (job.runBatch(limit = 5)) Unit
    assertNull(s.meta[SearchRefold.CURSOR_KEY])
    assertTrue(s.rows.values.all { it == SearchText.normalize(it) })
    assertEquals("invoice 2231", s.rows[2L])
    assertEquals("parking", s.rows[4L])
    assertEquals(SearchText.normalize("مدرسہ"), s.rows[5L])
    assertEquals(10, job.changed)   // "bank alfalah" was already folded
    assertFalse(SearchRefold(s).runBatch(limit = 5))   // done: nothing more, ever
  }

  @Test fun aKillMidBatchResumesAfterTheLastWholeBatch() {
    val s = store(12)
    assertTrue(SearchRefold(s).runBatch(limit = 5))
    assertEquals("5", s.meta[SearchRefold.CURSOR_KEY])
    s.failAfterWrites = s.writes + 2
    runCatching { SearchRefold(s).runBatch(limit = 5) }
    assertEquals("5", s.meta[SearchRefold.CURSOR_KEY])
    assertEquals(oldAli, s.rows[6L])   // rolled back with its batch
    s.failAfterWrites = Int.MAX_VALUE
    while (SearchRefold(s).runBatch(limit = 5)) Unit
    assertNull(s.meta[SearchRefold.CURSOR_KEY])
    assertTrue(s.rows.values.all { it == SearchText.normalize(it) })
  }

  @Test fun noMarkerMeansNothingToDo() {
    val s = store(3).apply { meta.clear() }
    assertFalse(SearchRefold(s).runBatch())
    assertEquals(oldAli, s.rows[1L])
  }

  @Test fun anEmptyArchiveFinishesAtOnce() {
    val s = Memory().apply { meta[SearchRefold.CURSOR_KEY] = "0" }
    assertFalse(SearchRefold(s).runBatch())
    assertNull(s.meta[SearchRefold.CURSOR_KEY])
  }
}
