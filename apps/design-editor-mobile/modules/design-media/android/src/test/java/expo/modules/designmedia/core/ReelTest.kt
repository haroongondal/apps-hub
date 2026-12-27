package expo.modules.designmedia.core

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.double
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import kotlin.math.abs

// The phone's reel maths against packages/media-core/fixtures/reel-golden.json, which the TypeScript planner writes.
class ReelTest {
  private val golden = Json.parseToJsonElement(fixtureText("reel-golden.json")).jsonObject
  private val cases = golden.getValue("cases").jsonArray.map { it.jsonObject }
  private fun near(a: Double, b: Double, what: String, eps: Double = 1e-5) = assertTrue("$what: $a vs $b", abs(a - b) <= eps)
  private fun planOf(c: JsonObject) = decodePlan(c.getValue("plan").jsonObject) as ComposePlan

  @Test fun everyGoldenPlanDecodesWithItsReelAndPassesTheCheck() {
    assertEquals(3, cases.size)
    for (c in cases) {
      val p = planOf(c)
      val reel = assertNotNullAndGet(p.reel, c)
      assertNull(Reel.problem(p, reel))
      assertEquals(c.getValue("plan").jsonObject.getValue("reel").jsonObject.getValue("shots").jsonArray.size, reel.shots.size)
      // Encoding and decoding again gives the same plan.
      assertEquals(p, decodePlan(encodePlan(p)))
    }
  }

  private fun assertNotNullAndGet(r: ReelBlock?, c: JsonObject): ReelBlock { assertNotNull("${c["name"]} has no reel", r); return r!! }

  @Test fun looksMatchTheTypeScript() {
    val looks = golden.getValue("looks").jsonObject
    assertEquals(looks.keys, Reel.LOOKS.keys)
    for ((k, v) in looks) v.jsonArray.forEachIndexed { i, e -> near(Reel.LOOKS.getValue(k)[i], e.jsonPrimitive.double, "$k[$i]", 1e-9) }
  }

  @Test fun startsRectanglesFramesAndMusicGainMatchTheTypeScript() {
    for (c in cases) {
      val name = c.getValue("name").jsonPrimitive.content
      val p = planOf(c)
      val reel = p.reel!!
      c.getValue("starts").jsonArray.forEachIndexed { i, e -> near(Reel.starts(p)[i], e.jsonPrimitive.double, "$name start $i") }
      for (s in c.getValue("rects").jsonArray.map { it.jsonObject }) {
        val i = s.getValue("shot").jsonPrimitive.int
        val r = Reel.rectAt(reel, i, p.clips[i].outS - p.clips[i].inS, s.getValue("localS").jsonPrimitive.double)
        val want = s.getValue("rect").jsonArray.map { it.jsonPrimitive.double }
        listOf(r.x, r.y, r.w, r.h).forEachIndexed { k, v -> near(v, want[k], "$name shot $i rect[$k]") }
      }
      for (f in c.getValue("frames").jsonArray.map { it.jsonObject }) {
        val t = f.getValue("t").jsonPrimitive.double
        val got = Reel.frameAt(p, reel, t)
        val at = "$name t=$t"
        assertEquals(at, f.getValue("shot").jsonPrimitive.int, got.base.shot)
        near(got.base.scale, f.getValue("baseScale").jsonPrimitive.double, "$at base scale")
        val over = f["over"]
        if (over == null || over is JsonNull) assertNull(at, got.over) else {
          val o = over.jsonObject
          val g = got.over ?: return fail("$at: no over layer")
          assertEquals(at, o.getValue("shot").jsonPrimitive.int, g.shot)
          near(g.alpha, o.getValue("alpha").jsonPrimitive.double, "$at alpha")
          near(g.dx, o.getValue("dx").jsonPrimitive.double, "$at dx")
          near(g.scale, o.getValue("scale").jsonPrimitive.double, "$at scale")
          near(g.blur, o.getValue("blur").jsonPrimitive.double, "$at blur")
        }
        val tint = f["tint"]
        if (tint == null || tint is JsonNull) assertNull(at, got.tint) else {
          assertEquals(at, tint.jsonObject.getValue("color").jsonPrimitive.content, got.tint?.color)
          near(got.tint!!.amount, tint.jsonObject.getValue("amount").jsonPrimitive.double, "$at tint")
        }
        val title = f["title"]
        if (title == null || title is JsonNull) assertNull(at, got.title) else {
          near(got.title!!.alpha, title.jsonObject.getValue("alpha").jsonPrimitive.double, "$at title alpha")
          near(got.title!!.rise, title.jsonObject.getValue("rise").jsonPrimitive.double, "$at title rise")
        }
      }
      for (g in c.getValue("gains").jsonArray.map { it.jsonObject }) {
        near(Reel.musicGain(p, reel, g.getValue("t").jsonPrimitive.double), g.getValue("gain").jsonPrimitive.double, "$name gain")
      }
    }
  }

  // Applies a column-major 4x4 to (x, y, 0, 1).
  private fun apply(m: FloatArray, x: Double, y: Double) = Pair(m[0] * x + m[4] * y + m[12], m[1] * x + m[5] * y + m[13])

  @Test fun theCropMatrixBringsTheCropsCornersToTheFramesCorners() {
    val r = ReelRect(0.2, 0.1, 0.42, 0.75)
    val m = Reel.cropMatrix(r)
    // Top-left of the crop (x, y in image shares, y down) in device coordinates (y up) goes to (-1, 1).
    val (ax, ay) = apply(m, 2 * r.x - 1, 1 - 2 * r.y)
    near(ax, -1.0, "left"); near(ay, 1.0, "top")
    val (bx, by) = apply(m, 2 * (r.x + r.w) - 1, 1 - 2 * (r.y + r.h))
    near(bx, 1.0, "right"); near(by, -1.0, "bottom")
    // The whole photo is the identity.
    assertTrue(Reel.cropMatrix(ReelRect(0.0, 0.0, 1.0, 1.0)).contentEquals(floatArrayOf(1f, 0f, 0f, 0f, 0f, 1f, 0f, 0f, 0f, 0f, 1f, 0f, 0f, 0f, 0f, 1f)))
  }

  @Test fun zoomedKeepsTheCentre() {
    val r = ReelRect(0.1, 0.2, 0.5, 0.6).zoomed(1.25)
    near(r.x + r.w / 2, 0.35, "cx"); near(r.y + r.h / 2, 0.5, "cy"); near(r.w, 0.4, "w")
  }

  @Test fun anItemsTimeIsReadEitherWayAndKeptInsideIt() {
    assertEquals(500_000L, Reel.localUs(3_500_000L, 3_000_000L, 2_000_000L)) // the time on the whole video
    assertEquals(500_000L, Reel.localUs(500_000L, 3_000_000L, 2_000_000L)) // the item's own time
    assertEquals(2_000_000L, Reel.localUs(9_000_000L, 3_000_000L, 2_000_000L))
    assertEquals(0L, Reel.localUs(-5L, 0L, 2_000_000L))
  }

  @Test fun theColourMatrixIsTheLookThenTheEnding() {
    val id = Reel.colourMatrix("natural", 1.0, null)
    assertTrue(id.contentEquals(floatArrayOf(1f, 0f, 0f, 0f, 0f, 1f, 0f, 0f, 0f, 0f, 1f, 0f, 0f, 0f, 0f, 1f)))
    val white = Reel.colourMatrix("film", 1.0, Reel.Tint("white", 1.0))
    for (r in 0 until 3) { for (c in 0 until 3) assertEquals(0f, white[c * 4 + r]); assertEquals(1f, white[12 + r]) }
    val half = Reel.colourMatrix("natural", 0.5, Reel.Tint("black", 0.5))
    near(half[0].toDouble(), 0.25, "darkened and half dipped")
    // Every look maps grey to something near grey and stays inside 0..1 for black and white.
    for (look in Reel.LOOKS.keys) {
      val m = Reel.colourMatrix(look, 1.0, null)
      for (v in listOf(0.0, 1.0)) for (r in 0 until 3) {
        val out = (m[r] + m[4 + r] + m[8 + r]) * v + m[12 + r]
        assertTrue("$look $v $r: $out", out > -0.1 && out < 1.15)
      }
    }
  }

  // Every frame of the reel, at its own rate, up to the ending.
  private fun framesBeforeTheEnding(p: ComposePlan, reel: ReelBlock): List<Reel.Frame> {
    val end = Reel.total(p) - (reel.outro?.durS ?: 0.0)
    return generateSequence(0.0) { it + 1.0 / p.fps }.takeWhile { it < end }.map { Reel.frameAt(p, reel, it) }.toList()
  }

  @Test fun theSafeRetryIsPlainCutsWithNoWhiteOrBlackFrame() {
    for (c in cases) {
      val p = planOf(c)
      assertTrue(Reel.needsOverlays(p.reel!!))
      val s = Reel.safe(p.reel!!)
      assertFalse(Reel.needsOverlays(s))
      assertNull(Reel.problem(p, s))
      for (f in framesBeforeTheEnding(p, s)) { assertNull(f.tint); assertNull(f.over) }
    }
  }

  @Test fun aPlanSavedWithFadesThroughWhiteOrBlackShowsCuts() {
    val p = planOf(cases.first())
    for (kind in listOf("dip-white", "dip-black")) {
      val old = p.reel!!.copy(transitions = p.reel!!.transitions.map { it.copy(kind = kind) })
      assertNull(Reel.problem(p, old))
      for (f in framesBeforeTheEnding(p, old)) assertNull(f.tint)
    }
  }

  // The review of 2026-12-27: every Upbeat reel failed, because a slide starts at 2 and Media3 1.11.1 throws outside -1..1.
  @Test fun everyOverlayIsPlacedWhereMedia3AcceptsIt() {
    val kinds = Reel.OVERLAY_KINDS.toList()
    for (c in cases) {
      val p = planOf(c)
      val all = p.reel!!.copy(transitions = p.reel!!.transitions.mapIndexed { i, t -> t.copy(kind = kinds[i % kinds.size]) })
      var placed = 0
      for (over in framesBeforeTheEnding(p, all).mapNotNull { it.over }) {
        val at = Reel.overlayPlace(over)
        assertTrue("$at", at.alpha in 0f..1f && at.frameX in -1f..1f && at.layerX in -1f..1f)
        near(at.frameX - at.layerX * at.scale.toDouble(), 2 * over.dx, "centre")
        placed++
      }
      assertTrue(placed > 0)
    }
  }

  // A plan the app did not make, or one damaged on the way, is refused at the boundary with the field it broke.
  @Test fun aBadReelBlockIsRefused() {
    val base = cases.first { it.getValue("name").jsonPrimitive.content == "cinematic" }.getValue("plan").jsonObject
    fun withReel(change: (MutableMap<String, kotlinx.serialization.json.JsonElement>) -> Unit): JsonObject {
      val reel = base.getValue("reel").jsonObject.toMutableMap().also(change)
      return JsonObject(base.toMutableMap().also { it["reel"] = JsonObject(reel) })
    }
    fun shot0(key: String, v: kotlinx.serialization.json.JsonElement) = { r: MutableMap<String, kotlinx.serialization.json.JsonElement> ->
      val shots = r.getValue("shots").jsonArray.toMutableList()
      shots[1] = JsonObject(shots[1].jsonObject.toMutableMap().also { it[key] = v })
      r["shots"] = JsonArray(shots)
    }
    val bad = mapOf(
      "version" to withReel { it["version"] = JsonPrimitive(2) },
      "look" to withReel { it["look"] = JsonPrimitive("sepia") },
      "rect outside" to withReel(shot0("from", JsonArray(listOf(0.7, 0.0, 0.42, 1.0).map { JsonPrimitive(it) }))),
      "ease" to withReel(shot0("ease", JsonPrimitive("bounce"))),
      "lengths" to withReel { it["transitions"] = JsonArray(it.getValue("transitions").jsonArray.drop(1)) },
      "transition" to withReel { r -> r["transitions"] = JsonArray(r.getValue("transitions").jsonArray.map { JsonObject(it.jsonObject.toMutableMap().also { m -> m["kind"] = JsonPrimitive("spin") }) }) },
      "transition too long" to withReel { r -> r["transitions"] = JsonArray(r.getValue("transitions").jsonArray.map { JsonObject(it.jsonObject.toMutableMap().also { m -> m["durS"] = JsonPrimitive(9.0) }) }) },
      "title" to withReel { r -> r["title"] = JsonObject(r.getValue("title").jsonObject.toMutableMap().also { it["text"] = JsonPrimitive("a\nb") }) },
      "fades" to withReel { it["fadeInS"] = JsonPrimitive(500.0) },
      "outro" to withReel { r -> r["outro"] = JsonObject(r.getValue("outro").jsonObject.toMutableMap().also { it["color"] = JsonPrimitive("red") }) },
    )
    for ((why, plan) in bad) {
      try { decodePlan(plan); fail("$why was accepted") } catch (e: IllegalArgumentException) {
        assertEquals(why, "reel: $why", e.message)
      }
    }
    // A plan with no reel block is an ordinary compose plan, as before.
    val plain = decodePlan(JsonObject(base.toMutableMap().also { it.remove("reel") })) as ComposePlan
    assertNull(plain.reel)
    assertFalse(encodePlan(plain).containsKey("reel"))
  }
}
