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
    assertTrue(store.contains("fun pinnedRows(sinceId: Long): List<Array<Any?>> = ClipLinks.pinnedPage(sinceId, savedTexts()) { since, limit ->"))
    assertTrue(store.contains("readableDatabase.rawQuery(ClipSchema.PINNED, arrayOf(since.toString(), limit.toString()))"))
    assertTrue(
      ClipSchema.PINNED.startsWith(
        "SELECT id, kind, text, pinned, COALESCE(pinned_at, at), source, label FROM clips " +
          "WHERE pinned = 1 AND kind = 'text' AND text IS NOT NULL AND label IS NULL ",
      ) && ClipSchema.PINNED.endsWith(" AND id > ? ORDER BY id ASC LIMIT ?"),
    )
  }

  /** The rules themselves run on real SQLite in src/__tests__/saved-texts.test.ts. */
  @Test fun aSavedTextIsNoPartOfTheHistoryAndGoesOnlyByItsOwnDelete() {
    assertTrue("writableDatabase.delete(\"clips\", ClipSchema.HISTORY, null)" in code("fun clearAll() {", "\n  }"))
    assertEquals("a repeat is judged by the newest clip", 2, Regex("rawQuery\\(ClipSchema.NEWEST, null\\)").findAll(store).count())
    assertEquals("no other read picks the newest row", 0, Regex("FROM clips ORDER BY at DESC").findAll(store).count())
    assertEquals("the lists share one order", 3, Regex("""\$\{ClipSchema\.ORDER\}""").findAll(store).count())
    assertTrue("only a clip is unpinned", store.contains("update(\"clips\", values, \"id = ? AND ${'$'}{ClipSchema.HISTORY}\", arrayOf(id.toString()))"))
    assertEquals("the menu's save and pin act on the clip, not on a saved text", 2, store.split("AND ${'$'}{ClipSchema.HISTORY} ORDER BY at DESC").size - 1)
  }

  @Test fun savingWithANameAsksTheRuleFirstAndTouchesNoCaptureRule() {
    val save = code("fun saveText(", "\n  }")
    assertTrue("$save", save.first { it.startsWith("val ") }.contains("SavedText.check(name, text)"))
    assertTrue("$save", save.none { it.contains("prefs") || it.contains("settle") || it.contains("setPrimaryClip") })
  }

  @Test fun aPastedSavedTextKeepsItsPlaceAndIsMarkedSensitive() {
    val reuse = code("fun reuse(", "\n  }")
    val saved = reuse.indexOf("if (saved) {")
    assertTrue("$reuse", saved >= 0)
    assertTrue("$reuse", reuse[saved + 1].contains("EXTRA_IS_SENSITIVE, true"))
    assertEquals("returns before the move to the top and the repeat mark", "return clip", reuse[saved + 2])
    assertTrue("$reuse", reuse.indexOfFirst { it.contains("put(\"at\"") } > saved && reuse.indexOfFirst { it.contains("lastFingerprint") } > saved)
  }

  // The bubble's views need Android: these pin what the owner asked of a saved text's row (2026-12-27).
  @Test fun theBubbleShowsASavedTextWholeUnderItsNameAndOnlyToScreenReaders() {
    val bubble = File("src/main/java/expo/modules/clipboardcore/android/Bubble.kt").readText()
    val row = bubble.substringAfter("private fun row(").substringBefore("private fun swipeable(")
    val saved = row.substringAfter("if (clip.label != null) {").substringBefore("} else {")
    assertTrue(saved, saved.contains("label(s, clip.label,") && saved.contains("label(s, clip.text ?: \"\","))
    assertTrue("cut short, a wrong number is not noticed: $saved", !saved.contains("maxLines") && !saved.contains("ellipsize"))
    assertTrue("another app's screen reading must not get it", row.contains("setAccessibilityDataSensitive(View.ACCESSIBILITY_DATA_SENSITIVE_YES)"))
    assertTrue(bubble.contains("BubblePlace.heading(i, saved)"))
  }

  // Deputy's screenshot goes to an AI, and a recording or a cast shows whatever is on the screen.
  @Test fun theBubbleListIsKeptOutOfPicturesOfTheScreenWhileItHoldsASavedText() {
    val bubble = File("src/main/java/expo/modules/clipboardcore/android/Bubble.kt").readText()
    val show = bubble.substringAfter("private fun showPanel() {").substringBefore("\n  }\n")
    val secure = show.indexOf("if (saved > 0) flags = flags or WindowManager.LayoutParams.FLAG_SECURE")
    assertTrue(show, secure in 0 until show.indexOf("m.addView(root, lp)"))
    // An open list never gains a row: every row is added before the window opens, and Undo closes the list and opens a new one.
    assertEquals(1, bubble.split("list.addView(row(").size - 1)
    assertTrue(show.indexOf("list.addView(row(") in 0 until secure)
    assertEquals(1, bubble.split("panel = root").size - 1)
  }

  // SQLiteDatabase.insert writes the values to the system log when it fails, a full disk included.
  @Test fun aFailedInsertNeverLogsTheClip() {
    assertEquals(0, store.split(".insert(").size - 1)
    assertEquals(2, store.split(".insertOrThrow(").size - 1)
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
