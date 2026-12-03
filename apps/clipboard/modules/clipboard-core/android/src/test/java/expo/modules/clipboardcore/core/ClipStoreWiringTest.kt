package expo.modules.clipboardcore.core

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * ClipStore (SQLite, needs Android) makes its decisions through the pure rules the state machine drives. These pin the calls, so a change in
 * ClipStore that stops asking them fails here.
 */
class ClipStoreWiringTest {
  private val store = File("src/main/java/expo/modules/clipboardcore/android/ClipStore.kt").readText()

  private fun code(from: String, to: String): List<String> =
    store.substringAfter(from).substringBefore(to).lines().map { it.trim() }.filter { it.isNotEmpty() && !it.startsWith("//") }

  @Test fun theSweepAsksExpirySweepForEveryRowAndDoesOnlyWhatItSays() {
    assertEquals(
      listOf(
        "val id = c.getLong(0)",
        "all.add(id)",
        "if (c.getString(1) == ClipKind.IMAGE.id) images.add(id)",
        "val pinnedAt = if (c.isNull(4)) null else c.getLong(4)",
        "when (val fate = Expiry.sweep(c.getString(1), c.getString(5), c.getLong(2), c.getInt(3) != 0, pinnedAt, now, days)) {",
        "Expiry.Sweep.Delete -> add(id)",
        "is Expiry.Sweep.Keep -> {",
        "if (fate.hide) toHide.add(id)",
        "if (fate.clamps.isNotEmpty()) clamps[id] = fate.clamps",
        "}",
        "}",
      ),
      code("while (c.moveToNext()) {\n          val id", "\n        }\n      }\n    }").let { listOf("val id = c.getLong(0)") + it.drop(1) },
    )
    assertTrue(store.contains("\"SELECT id, kind, at, pinned, pinned_at, CASE WHEN kind = 'text' AND length(text) <= \$RECHECK_CHARS THEN text END FROM clips\""))
  }

  @Test fun theSweepAlsoDeletesImageRowsWhoseFileIsGoneButNotOnesStillBeingWritten() {
    assertTrue(store.contains("val gone = expired + ImageClip.broken(images - expired.toSet(), imageDir().list()?.toList() ?: emptyList(), writing)"))
    assertTrue(store.contains("gone.forEach { db.delete(\"clips\", \"id = ?\", arrayOf(it.toString())) }"))
    assertTrue(store.contains("deleteImageFiles(gone)"))
    assertTrue(store.contains("sweepImages((all - gone.toSet()).toSet())"))
    // The row is saved and marked under the store's lock (the sweep is @Synchronized), and unmarked once its file work ends.
    assertTrue(store.contains("val id = synchronized(this) {"))
    assertTrue(store.contains("}).also { if (it > 0L && afterInsert != null) writing.add(it) }"))
    assertTrue(store.contains("val written = try { afterInsert(id) } finally { writing.remove(id) }"))
    assertTrue(store.substringAfter("private fun pruneAll(db: SQLiteDatabase)").let { it.indexOf("ImageClip.broken") in 0 until it.indexOf("sweepImages(") })
  }

  @Test fun betweenSweepsOnlyCodesOutsideTheirBoundsGo() {
    assertEquals(
      listOf(
        "val now = System.currentTimeMillis()",
        "if (Expiry.fullPruneDue(lastFullPrune, now)) return pruneAll(db)",
        "val (atOrBefore, after) = Expiry.codeGoneBounds(now)",
        "db.delete(\"clips\", \"kind = ? AND (at <= ? OR at > ?)\", arrayOf(ClipKind.CODE.id, atOrBefore.toString(), after.toString()))",
        "}",
      ),
      code("private fun prune(db: SQLiteDatabase) {", "@Synchronized"),
    )
  }

  @Test fun theShareReadsOnlyPinnedTextRowsAndPagesThroughClipLinks() {
    assertTrue(store.contains("fun pinnedRows(sinceId: Long): List<Array<Any?>> = ClipLinks.pinnedPage(sinceId) { since, limit ->"))
    assertTrue(
      store.contains(
        "\"SELECT id, kind, text, pinned, COALESCE(pinned_at, at), source FROM clips \" +\n" +
          "        \"WHERE pinned = 1 AND kind = 'text' AND text IS NOT NULL AND id > ? ORDER BY id ASC LIMIT ?\"",
      ),
    )
  }

  @Test fun deletingTheNewestClipForgetsItThroughCaptureGate() {
    assertEquals(
      listOf(
        "val forgotten = CaptureGate.forget(text, lastFingerprint)",
        "lastFingerprint = null",
        "dismissedHidden = forgotten.memory",
        "forgotten.disk?.let { prefs.edit().putInt(DISMISSED, it).apply() }",
        "}",
      ),
      code("private fun forget(text: String?) {", "\n  /**"),
    )
    assertTrue(store.contains("return CaptureGate.skip(via, fingerprint, lastFingerprint, dismissed, claimed, dismissedHidden)"))
    assertTrue(store.contains("prefs.edit().remove(DISMISSED).apply()\n    dismissedHidden = null\n    return id"))
    assertTrue(store.contains("if (newest?.first != id) return\n    forget(newest.second)"))
    assertTrue(store.contains("if (newest != null) forget(newest.second) else lastFingerprint = null"))
  }
}
