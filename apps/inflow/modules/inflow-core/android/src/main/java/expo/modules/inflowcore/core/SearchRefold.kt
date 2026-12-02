package expo.modules.inflowcore.core

interface RefoldStore {
  fun meta(key: String): String?
  fun setMeta(key: String, value: String)
  fun deleteMeta(key: String)
  fun <T> inTransaction(block: () -> T): T
  /** Items with id > [afterId], by id: (id, saved search text). */
  fun searchRows(afterId: Long, limit: Int): List<Pair<Long, String>>
  fun setSearch(id: Long, search: String)
}

/**
 * Schema v12 (owner, 2026-12-02): SearchText now folds the heh and yeh forms, native digits and the soft hyphen like normalize.ts, so
 * the search text saved under the older fold is folded once more. Folding folded text changes nothing, so the saved text is refolded
 * as it is (no source text is needed). The v12 migration sets [CURSOR_KEY] to "0"; this runs in the background in batches, each in
 * one transaction that also moves the cursor, so a kill resumes after the last whole batch. The key is deleted when every item is done.
 */
class SearchRefold(private val store: RefoldStore) {
  /** Rows rewritten by this instance. */
  var changed = 0
    private set

  /** One batch; true when more remain. */
  fun runBatch(limit: Int = 500): Boolean {
    val after = store.meta(CURSOR_KEY)?.toLongOrNull() ?: return false
    return store.inTransaction {
      val rows = store.searchRows(after, limit)
      for ((id, search) in rows) {
        val folded = SearchText.normalize(search)
        if (folded != search) { store.setSearch(id, folded); changed++ }
      }
      if (rows.size < limit) store.deleteMeta(CURSOR_KEY) else store.setMeta(CURSOR_KEY, rows.last().first.toString())
      rows.size == limit
    }
  }

  companion object {
    /** The v12 migration (SqlItemStore.SCHEMA_V12) sets it to "0": the refold starts at the first item. */
    const val CURSOR_KEY = "searchRefoldCursor"
  }
}
