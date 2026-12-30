package expo.modules.designmedia.core

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.time.ZoneId

// The Wave 24 review's findings on the phone's side of the reel (docs/handoffs/wave-25.md, "Review fixes").
class ReelReviewTest {
  private val golden = Json.parseToJsonElement(fixtureText("reel-golden.json")).jsonObject
  private fun case(name: String): ComposePlan =
    decodePlan(golden.getValue("cases").jsonArray.map { it.jsonObject }.first { it.getValue("name").jsonPrimitive.content == name }.getValue("plan").jsonObject) as ComposePlan

  // W24-3: the safe retry lays nothing over the photos, so a GPU that fails overlays does not fail it again.
  @Test fun theSafeRetryHasNoOverlayAtAllAndATitleCountsAsOne() {
    for (name in listOf("calm", "upbeat", "cinematic")) {
      val p = case(name)
      val reel = p.reel!!
      assertTrue("$name has a title", reel.title != null)
      assertTrue(Reel.overlays(reel, 0).contains("title"))
      assertTrue("$name needs overlays for its title", Reel.needsOverlays(reel))
      val safe = Reel.safe(reel)
      assertTrue(safe.safe)
      for (i in safe.shots.indices) assertEquals("$name shot $i", emptyList<String>(), Reel.overlays(safe, i))
      assertFalse(Reel.needsOverlays(safe))
      assertNull(Reel.problem(p, safe))
    }
    // A title-only reel of dips still counts as using overlays (the title's words).
    val dips = case("calm").reel!!.let { r -> r.copy(transitions = r.transitions.map { it.copy(kind = "dip-white") }) }
    assertTrue(Reel.needsOverlays(dips))
  }

  @Test fun theTitleCardTakesTheFirstShotAndKeepsItsMoveInsideTheCard() {
    val p = case("cinematic")
    val reel = p.reel!!
    val (q, r) = Reel.withTitleCard(p, reel, "file:///cache/reel-title/x.jpg")
    assertEquals("file:///cache/reel-title/x.jpg", q.clips[0].uri)
    assertEquals(p.clips.drop(1), q.clips.drop(1))
    assertTrue(r.titleCard)
    assertEquals(ReelRect(0.0, 0.0, 1.0, 1.0), r.shots[0].from)
    // The move is the same move, now in the card's own coordinates: the shown part of the photo is unchanged.
    val s = reel.shots[0]
    val t = r.shots[0].to
    assertEquals(s.from.x + t.x * s.from.w, s.to.x, 1e-9)
    assertEquals(s.from.w * t.w, s.to.w, 1e-9)
    assertNull(Reel.problem(q, r))
    // Baked dark, so the colour matrix does not darken it again; without a card it does.
    assertEquals(1.0, Reel.darken(r, 0), 0.0)
    assertEquals(Reel.TITLE_DARKEN, Reel.darken(reel, 0), 0.0)
    assertEquals(1.0, Reel.darken(reel, 1), 0.0)
    // A reel with no title is left alone.
    val untitled = reel.copy(title = null, shots = reel.shots.mapIndexed { i, x -> if (i == 0) x.copy(title = false) else x })
    assertSame(p, Reel.withTitleCard(p, untitled, "file:///x").first)
  }

  // W24-8: the next photo's bitmap is wanted only around its transition.
  @Test fun theNextPhotoIsNeededOnlyFromJustBeforeItsTransition() {
    val p = case("upbeat")
    val reel = p.reel!!
    val i = reel.transitions.indexOfFirst { it.kind in Reel.OVERLAY_KINDS && it.durS > 0 }
    assertTrue(i >= 0)
    val dur = p.clips[i].outS - p.clips[i].inS
    val t = reel.transitions[i].durS
    assertFalse(Reel.nextNeeded(p, reel, i, 0.0))
    assertFalse(Reel.nextNeeded(p, reel, i, dur - t - Reel.LEAD_S - 0.01))
    assertTrue(Reel.nextNeeded(p, reel, i, dur - t - Reel.LEAD_S + 0.01))
    assertTrue(Reel.nextNeeded(p, reel, i, dur))
    assertFalse(Reel.nextNeeded(p, Reel.safe(reel), i, dur))
    val cut = reel.transitions.indexOfFirst { it.kind == "cut" }
    if (cut >= 0) assertFalse(Reel.nextNeeded(p, reel, cut, p.clips[cut].outS))
  }

  @Test fun oneSlotHoldsOneValueAndMakesItOnce() {
    val slot = OneSlot<Int, String>()
    var made = 0
    assertEquals("a", slot.get(1) { made++; "a" })
    assertEquals("a", slot.get(1) { made++; "b" })
    assertEquals(1, made)
    assertEquals("c", slot.get(2) { made++; "c" })
    assertEquals(2, slot.held())
    slot.clear()
    assertNull(slot.held())
    assertEquals("d", slot.get(2) { "d" })
  }

  @Test fun theBlurSoftensAnEdgeKeepsAlphaAndAFlatPictureStaysFlat() {
    val w = 40
    val h = 10
    val px = IntArray(w * h) { if (it % w < w / 2) 0xff000000.toInt() else 0x80ffffff.toInt() }
    val b = Blur.box(px, w, h, 3, 3)
    val mid = { x: Int -> (b[5 * w + x] shr 16) and 255 }
    assertEquals(0, mid(2))
    assertEquals(255, mid(37))
    assertTrue(mid(19) in 40..215 && mid(20) in 40..215)
    for (i in px.indices) assertEquals(px[i] ushr 24, b[i] ushr 24)
    val flat = IntArray(w * h) { 0xff336699.toInt() }
    assertTrue(Blur.box(flat, w, h, 5, 2).all { it == 0xff336699.toInt() })
    // Horizontal only: rows stay apart.
    val rows = IntArray(w * h) { if (it / w < 5) 0xff000000.toInt() else 0xffffffff.toInt() }
    val hb = Blur.box(rows, w, h, 4, 0, passes = 1)
    assertEquals(0, (hb[4 * w + 10] shr 16) and 255)
    assertEquals(255, (hb[5 * w + 10] shr 16) and 255)
    assertEquals(0x80, (Blur.darken(intArrayOf(0x80ffffff.toInt()), 0.5)[0] ushr 24))
    assertEquals(127, (Blur.darken(intArrayOf(0xffffffff.toInt()), 0.5)[0] shr 16) and 255)
  }

  // W24-4: the picker's photos are spread across the window or the search's matches, never only the newest 500.
  @Test fun reelPhotosSpreadAcrossTheYearAndAcrossSearchMatches() {
    val day = 86_400_000L
    val rows = (0 until 3650).map { it.toLong() to it * day / 10 } // ten photos a day for a year
    val picked = PhotoTimes.forReel(rows, 0, 365 * day, null)
    assertEquals(PhotoTimes.LIMIT, picked.size)
    val times = picked.map { rows[it.toInt()].second }
    assertTrue(times.first() < 10 * day && times.last() > 350 * day)
    assertEquals(times.sorted(), times)
    val only = (0 until 3650 step 3).map { it.toLong() }.toSet()
    val matched = PhotoTimes.forReel(rows, 0, 0, only).map { rows[it.toInt()].second }
    assertEquals(PhotoTimes.LIMIT, matched.size)
    assertTrue("${matched.first()} ${matched.last()}", matched.first() < 10 * day && matched.last() > 350 * day)
  }

  // W24-5: per-day counts count every photo, by the phone's own days.
  @Test fun dayCountsCountEveryPhotoByLocalDay() {
    val zone = ZoneId.of("Asia/Karachi") // UTC+5
    val hour = 3_600_000L
    val d0 = java.time.LocalDate.of(2026, 11, 21).atStartOfDay(zone).toInstant().toEpochMilli()
    val times = List(700) { d0 + 10 * hour } + List(30) { d0 + 23 * hour + 30 * 60_000 } + List(5) { d0 + 25 * hour } + listOf(d0 - 1)
    val counts = PhotoTimes.dayCounts(times, d0, d0 + 48 * hour, zone)
    assertEquals(listOf(d0 to 730, d0 + 24 * hour to 5), counts)
  }

  // Nit: a stale snapshot no longer wins over lines another call wrote meanwhile.
  @Test fun mergeKeepsTheirNewerLinesAndOurNewMeasures() {
    val px = PixelSignals(0.1, 20.0, 0.1, 0.1, 0.1)
    val bare = ReelMeasure(true, 100.0, px)
    val faced = bare.copy(faces = listOf(FaceBox(0.1, 0.1, 0.2, 0.2)))
    val snapshot = mapOf(1L to (5L to bare), 2L to (5L to bare))
    val ours = snapshot + (3L to (7L to bare)) // we measured photo 3
    val theirs = mapOf(1L to (5L to faced), 2L to (6L to bare), 4L to (8L to faced), 3L to (7L to faced))
    val m = ReelCache.merge(snapshot, ours, theirs)
    assertEquals(faced, m.getValue(1L).second) // their faces stay
    assertEquals(6L, m.getValue(2L).first) // their newer measure stays
    assertEquals(faced, m.getValue(4L).second)
    assertEquals(faced.faces, m.getValue(3L).second.faces) // our new line keeps the faces they found for the same version
  }

  // W24-9: a photo the index has not reached is measured like the index measures (512 px, Clean up's Laplacian).
  @Test fun theFallbackSharpnessIsTheIndexMeasure() {
    val src = File(moduleDir(), "src/main/java/expo/modules/designmedia/android/ReelCandidates.kt").readText()
    assertTrue(src.contains("Gallery.scores(ctx, m.id)?.laplacian"))
    assertFalse(src.contains("ReelSignals.laplacian("))
    assertTrue(src.contains("reel-signals-2.txt"))
  }

  // A soft photo of an old print is not blurry in a reel either: both answers must come from the same photos, print check included.
  @Test fun aReelAndCleanUpJudgeTheSamePhotos() {
    val src = File(moduleDir(), "src/main/java/expo/modules/designmedia/android/CleanupTool.kt").readText()
    assertEquals("photos are put together in one place", 1, Regex("\\bCleanupPhoto\\(").findAll(src).count())
    assertEquals("for the groups and for the reel", 2, Regex("= photos\\(ctx, ").findAll(src).count())
  }

  // fixtures.dir is packages/media-core/fixtures; the module sits under apps/ from the same repository root.
  private fun moduleDir(): File {
    var root: File? = File(System.getProperty("fixtures.dir")).absoluteFile
    while (root != null && !File(root, "apps/design-editor-mobile").isDirectory) root = root.parentFile
    return File(root ?: error("repository root not found"), "apps/design-editor-mobile/modules/design-media/android")
  }
}
