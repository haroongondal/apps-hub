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

  @Test fun resumingEndsThePauseForGoodAndStillRefusesACopyMadeInIt() {
    val resume = code("fun resume() {", "fun neverSaveApps")
    assertTrue("a clock set back must not pause again: $resume", resume.any { it.contains("remove(PAUSED_UNTIL)") })
    assertTrue("$resume", resume.any { it.contains("settle(") })
  }

  @Test fun aCopyIsSettledWhenItIsJudgedOrPutBackAndNeverByADelete() {
    for (function in listOf("fun remove(", "fun clearAll(")) {
      val body = code(function, "\n  }")
      assertTrue(function, body.none { it.contains("settle") || it.contains("prefs") })
      assertTrue(function, "lastFingerprint = null" in body)
    }
    assertTrue("no hash of a clip goes to disk", !store.contains("putInt(DISMISSED"))
    val text = code("private fun capture(", "\n  }")
    assertTrue("saved first, then settled", text.indexOf("if (id >= 0L) settle(stamp)") > text.indexOfFirst { it.startsWith("val id = addId(") })
    val image = code("private fun captureImage(", "\n  }")
    assertTrue("a picture still being read is not a repeat", "if (fingerprint != unreadImage) settle(stamp)" in image)
    assertTrue("a picture is judged once its bytes are in", image.indexOf("if (id >= 0L) settle(stamp)") > image.indexOf("unreadImage = null"))
    assertEquals("a row that could not be written is not judged", 1, Regex("""lastFingerprint = null\s+return -1L""").findAll(store).count())
    // Every clip Clipboard puts back goes through put, which settles it; copyText is new text, saved by the next read like any copy.
    val callers = listOf("android/Bubble.kt", "ClipboardCoreModule.kt").map { File("src/main/java/expo/modules/clipboardcore/$it").readText() }
    assertEquals(listOf(0, 1), callers.map { Regex("""\.setPrimaryClip\(""").findAll(it).count() })
    assertTrue(callers[1].contains("Function(\"copyText\") { text: String -> clipboard.setPrimaryClip("))
  }
}
