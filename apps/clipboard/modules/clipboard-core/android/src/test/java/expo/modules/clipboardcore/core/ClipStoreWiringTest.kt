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
        "if (c.getString(1) == ClipKind.IMAGE.id) images.add(ImageClip.Row(id, c.getInt(3) != 0, c.getInt(6) != 0))",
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
    assertTrue(store.contains("ClipSchema.sweepSelect(RECHECK_CHARS), null,"))
  }

  @Test fun theSweepAlsoDeletesImageRowsWhoseFileIsGoneButNeverPinnedOrLegacyOnes() {
    assertTrue(store.contains("if (c.getString(1) == ClipKind.IMAGE.id) images.add(ImageClip.Row(id, c.getInt(3) != 0, c.getInt(6) != 0))"))
    assertTrue(store.contains("val gone = expired + ImageClip.broken(images.filter { it.id !in expired }, imageDir().list()?.toList() ?: emptyList())"))
    assertTrue(store.contains("gone.forEach { db.delete(\"clips\", \"id = ?\", arrayOf(it.toString())) }"))
    assertTrue(store.contains("deleteImageFiles(gone)"))
    assertTrue(store.contains("sweepImages((all - gone.toSet()).toSet())"))
    // An image row is saved with has_file, and the upgrade marks the rows whose file is already there.
    assertTrue(store.contains("if (afterInsert != null) put(\"has_file\", 1)"))
    assertTrue(store.contains("ClipSchema.upgrade(oldVersion, ImageClip.filed(imageDir().list()?.toList() ?: emptyList())).forEach { db.execSQL(it) }"))
    assertTrue(store.contains("db.execSQL(ClipSchema.CREATE)"))
    assertTrue(store.contains("SQLiteOpenHelper(context, \"clips.db\", null, ClipSchema.VERSION)"))
    // The capture (row, then file) and the sweep hold the same lock, so the sweep never runs between them.
    assertTrue(Regex("@Synchronized\\s+private fun addId\\(").containsMatchIn(store))
    assertTrue(Regex("@Synchronized\\s+private fun pruneAll\\(").containsMatchIn(store))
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
