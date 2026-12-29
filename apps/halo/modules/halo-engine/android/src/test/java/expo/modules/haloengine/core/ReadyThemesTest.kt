package expo.modules.haloengine.core

import expo.modules.haloengine.core.faces.BookPage
import expo.modules.haloengine.core.faces.MonthPage
import java.time.LocalDate
import java.util.Locale
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** Every ready-made theme, and every face at its largest, painted with the real fonts and measured. */
class ReadyThemesTest {
  /** A screen in px, and 12 dp on it: the drift. The last one is the first with notification icons and the music card up, which take the bottom. */
  private class Screen(val name: String, val w: Int, val h: Int, val drift: Float, val taken: Int = 0)
  private val screens = listOf(Screen("large", 1080, 2400, 33f), Screen("small", 720, 1280, 24f), Screen("with music", 1080, 2400, 33f, taken = 560))

  private val fullMoon = LocalDate.of(2026, 9, 26).toEpochDay() // the most light the moon face ever gives
  // Long and wide: the widest digits, the longest words, a date as Portuguese writes it.
  private val moments = listOf(Triple(20, 48, true), Triple(11, 38, true), Triple(12, 28, false))
  private val longDate = "qua., 30 de set."

  private fun colours(t: Theme) = t.colours.palette.map { 0xFF000000.toInt() or it.drop(1).toInt(16) }.toIntArray()

  private fun list(face: Face, t: Theme, s: Screen, m: Triple<Int, Int, Boolean>) = DrawList().also {
    val inset = 2 * s.drift // as FaceView
    face.draw(FaceInput(m.first, m.second, 0, longDate, 100, true, "12:58", colours(t), inset, inset, s.w - inset, s.h - s.taken - inset, t.faceOptions.copy(h24 = m.third), fullMoon), it)
  }

  /** Half size: a quarter of the work, and the shares stay the same. */
  private fun paint(d: DrawList, s: Screen) = Raster(s.w / 2, s.h / 2).also { it.draw(d, 0.5f) }

  private fun looks(): List<Pair<String, Theme>> = ReadyThemes.all.map { it.name to it } + Faces.all.map { it() }.map { f ->
    "${f.name} at its largest" to Theme("x", "X", f.id, FaceOptions(size = "l", alarm = true, seconds = true), SettingsColors(ColorSource.PALETTE, listOf("#FFFFFF", "#FFFFFF")))
  }

  @Test fun littleOfTheScreenIsLitAndNothingLeavesItWhileItDrifts() {
    for ((name, t) in looks()) for (s in screens) for (m in moments) {
      val px = paint(list(Faces.of(t, s.drift), t, s, m), s)
      val lit = px.pixels
      val share = lit.count(Raster::isLit) / lit.size.toDouble()
      val where = "$name, ${s.name}, ${m.first}:${m.second}"
      assertTrue("$where lights ${"%.1f".format(share * 100)}%", share < 0.15)
      assertTrue("$where shows something", share > 0.002)
      // Any pixel that is not black must have room to move by the drift in every direction.
      val edge = (s.drift / 2).toInt() - 1
      val bottom = (s.h - s.taken) / 2 - edge // the icons and the music card start here
      for (i in lit.indices) if (lit[i] and 0xFFFFFF != 0) {
        val x = i % px.w; val y = i / px.w
        assertTrue("$where: ink at ${2 * x},${2 * y}", x >= edge && x < px.w - edge && y >= edge && y < bottom)
      }
    }
  }

  @Test fun edgeLightsStayUnderTheLimitTogetherWithTheirClock() {
    val withLights = ReadyThemes.all.filter { it.edge.on }
    assertTrue(withLights.size in 2..5) // they move all the time, so only a few themes have them
    for (t in withLights) {
      val s = screens[0]
      val r = paint(list(Faces.of(t, s.drift), t, s, moments[0]), s)
      val d = DrawList().also { PatternSample.draw(t.edge.pattern, colours(t), it, height = 300f * s.h / s.w, thicknessPx = 3.1f, music = false) }
      val wide = DrawList() // the glow, counted as if all of it were bright
      for (i in 0 until d.opCount) {
        val at = d.start[i]
        if (d.kind[i] == DrawList.DOT) wide.dot(d.points[at], d.points[at + 1], d.size[i] + d.glow[i], d.color[i], 0f)
        else wide.polyline(d.points.copyOfRange(at, at + 2 * d.count[i]), d.count[i], d.color[i], d.size[i] + 2 * d.glow[i], 0f, d.closed[i])
      }
      r.draw(wide, s.w / 2 / 300f)
      val share = r.pixels.let { p -> p.count(Raster::isLit) / p.size.toDouble() }
      assertTrue("${t.name} with lights: ${"%.1f".format(share * 100)}%", share < 0.15)
    }
  }

  @Test fun longMonthAndDayNamesStayInside() {
    val s = screens[1]
    for (tag in listOf("pt", "de", "ru", "fi", "vi", "sw")) for (face in listOf(MonthPage { Locale.forLanguageTag(tag) }, BookPage { Locale.forLanguageTag(tag) })) {
      val t = Theme("x", "X", face.id, FaceOptions(size = "l"), SettingsColors(ColorSource.PALETTE, listOf("#FFFFFF")))
      for (month in 1..12) {
        val d = DrawList()
        face.draw(FaceInput(20, 48, 0, longDate, 100, true, null, colours(t), 48f, 48f, s.w - 48f, s.h - 48f, t.faceOptions, LocalDate.of(2026, month, 14 + month % 7).toEpochDay()), d)
        val r = paint(d, s)
        val p = r.pixels
        for (i in p.indices) if (p[i] and 0xFFFFFF != 0) assertTrue("${face.id} $tag $month", i % r.w in 12 until r.w - 12)
      }
    }
  }

  @Test fun wordsAndNumbersCanBeReadInTheDark() {
    for (t in ReadyThemes.all) {
      val d = list(Faces.of(t, 33f), t, screens[0], moments[0])
      val texts = (0 until d.opCount).filter { d.kind[it] == DrawList.TEXT }
      for (i in texts) assertTrue("${t.name}: ${d.text[i]} is ${d.size[i]} px", d.size[i] >= 26f && d.color[i] ushr 24 >= 0x66)
      assertTrue("${t.name}: something is as bright as its colour", (0 until d.opCount).any { d.color[it] ushr 24 == 0xFF })
      for (c in t.colours.palette) assertTrue("${t.name} $c", listOf(1, 3, 5).maxOf { c.substring(it, it + 2).toInt(16) } >= 0xD0)
    }
  }

  @Test fun theDateLineIsAsLargeOnEveryTheme() {
    for (t in ReadyThemes.all.filter { it.faceOptions.date || it.faceOptions.battery }) {
      val d = DrawList()
      Faces.of(t, 33f).draw(FaceInput(10, 9, 0, "Wed 18 Nov", 87, false, null, colours(t), 66f, 66f, 1014f, 2334f, t.faceOptions, fullMoon), d)
      val line = (0 until d.opCount).filter { d.kind[it] == DrawList.TEXT && ("87%" in d.text[it]!! || "Nov" in d.text[it]!!) }
      assertTrue(t.name, line.isNotEmpty())
      for (i in line) assertTrue("${t.name}: ${d.text[i]} is ${d.size[i]} px, alpha ${d.color[i] ushr 24}", d.size[i] >= 45f && d.color[i] ushr 24 >= 0xA0)
    }
  }

  // What the always-on screen really draws: it has no music, so no beat ever comes, and the lights run on made-up motion.
  @Test fun theNeonSignIsAClosedLineAtEveryMoment() {
    val t = ReadyThemes.all.single { it.id == "neon-sign" }
    for (second in 2..60 step 2) {
      val d = DrawList().also { PatternSample.draw(t.edge.pattern, colours(t), it, height = 667f, thicknessPx = 3.1f, music = false, seconds = second) }
      val r = Raster(300, 667).also { it.draw(d) }
      val p = r.pixels
      for (y in 40 until 627) for (side in listOf(0..29, 270..299)) assertTrue("dark at ${side.first},$y after $second s", side.any { Raster.isLit(p[y * r.w + it]) })
      for (x in 40 until 260) for (side in listOf(0..29, 637..666)) assertTrue("dark at $x,${side.first} after $second s", side.any { Raster.isLit(p[it * r.w + x]) })
    }
  }

  @Test fun noThemeRedrawsMoreThanOnceAMinute() {
    for (t in ReadyThemes.all) assertEquals(t.name, 60_000L, Faces.of(t, 0f).tickMs(t.faceOptions))
    for (f in Faces.all.map { it() }) {
      assertEquals(f.id, 60_000L, f.tickMs(FaceOptions()))
      assertEquals(f.id, if (f.supportsSeconds) 1_000L else 60_000L, f.tickMs(FaceOptions(seconds = true)))
    }
  }

  @Test fun theyAreManyAndNoTwoAreAlike() {
    val all = ReadyThemes.all
    assertTrue("${all.size}", all.size >= 16)
    assertEquals("each has a face of its own", all.size, all.map { it.face }.toSet().size)
    assertEquals(all.size, all.map { it.id }.toSet().size)
    assertEquals(all.size, all.map { it.name.lowercase() }.toSet().size)
    assertTrue("all six newer faces are offered", all.map { it.face }.containsAll(listOf("moon", "book-page", "tall-lines", "handwritten", "month", "radio-dial")))
    // At arm's length: brightness in squares of 80 px, so that thin and thick, high and low count, and colour does not.
    fun far(t: Theme): DoubleArray {
      val s = screens[0]
      val r = paint(list(Faces.of(t, s.drift), t, s, Triple(10, 9, true)), s)
      val cols = 14
      val out = DoubleArray(cols * 30)
      r.pixels.forEachIndexed { i, p -> out[minOf(i / r.w / 40, 29) * cols + minOf(i % r.w / 40, cols - 1)] += maxOf(p shr 16 and 0xFF, p shr 8 and 0xFF, p and 0xFF).toDouble() }
      return out
    }
    val seen = all.map { it.name to far(it) }
    for (i in seen.indices) for (j in 0 until i) {
      val (a, b) = seen[i].second to seen[j].second
      val apart = a.indices.sumOf { kotlin.math.abs(a[it] - b[it]) } / (a.sum() + b.sum())
      assertTrue("${seen[i].first} and ${seen[j].first} are ${"%.2f".format(apart)} apart", apart > 0.35)
    }
  }

  @Test fun eachIsAnOrdinaryThemeThatSurvivesTheSettingsAndOlderHalos() {
    val patterns = Patterns.all.map { it().id }.toSet()
    val faces = Faces.all.map { it().id }.toSet()
    for (t in ReadyThemes.all) {
      assertEquals(t, SettingsCodec.decode(SettingsCodec.encode(Settings(themes = listOf(t)))).themes.single())
      assertTrue(t.name, t.face in faces && t.edge.pattern in patterns && !t.photo && t.design == null && Themes.validId(t.id))
      assertTrue("sentence case: ${t.name}", t.name.length <= 40 && t.name[0].isUpperCase() && t.name.split(' ').drop(1).none { w -> w != "UTC" && w[0].isUpperCase() })
      // A settings file opened in a Halo that lacks the face shows the plain clock instead.
      assertEquals("big-digits", Themes.usable(t, faces - t.face + "big-digits", photoExists = false).face)
    }
    assertEquals(listOf("Quiet nights", "Big and clear", "Old favourites", "More at a glance"), ReadyThemes.groups.map { it.name })
  }
}
