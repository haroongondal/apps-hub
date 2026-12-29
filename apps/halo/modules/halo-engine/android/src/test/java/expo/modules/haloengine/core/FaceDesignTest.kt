package expo.modules.haloengine.core

import expo.modules.haloengine.core.faces.DesignFace
import java.io.File
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class FaceDesignTest {
  private val time = FacePart("time", 0.5, 0.3, 0.9, 0.24, "center", "Jost", 700, "#FFFFFF")
  private val date = FacePart("date", 0.1, 0.36, 0.8, 0.055, "left", "Atkinson Hyperlegible Next", 400, "#646668")
  private val battery = FacePart("battery", 0.9, 0.41, 0.4, 0.05, "right", "Playfair Display", 400, "#F2C94C")
  private val icons = FacePart("icons", 0.5, 0.62, 0.7, 0.075)
  private val design = FaceDesign(1080, 2400, listOf(time, date, battery, icons))
  private val theme = Theme("face", "Face", FaceDesign.FACE, photo = true, dim = 0.0, design = design)

  private fun input(w: Float, h: Float, pct: Int = 87, h24: Boolean = true) =
    FaceInput(9, 5, 0, "Wed 18 Nov", pct, true, "07:30", intArrayOf(1), 0f, 0f, w, h, FaceOptions(h24 = h24))

  private fun draw(w: Float, h: Float, pct: Int = 87, h24: Boolean = true) = DrawList().also { DesignFace(design, 0f).draw(input(w, h, pct, h24), it) }

  // The app's settings.ts runs the same cases.
  @Test fun everyCaseReadsAsTheAppReadsIt() {
    val cases = Json.parseToJsonElement(File("../fixtures/face-design.cases.json").readText()).jsonArray
    assertTrue(cases.size >= 8)
    for (c in cases.map { it.jsonObject }) {
      val name = c.getValue("name").jsonPrimitive.content
      val got = SettingsCodec.decode("""{"themes":[{"id":"x","face":"design","design":${c.getValue("input")}}]}""").themes.single().design
      val want = c.getValue("expected")
      if (want is JsonNull) assertNull(name, got) else assertEquals(name, FaceDesign.decode(want), got)
      if (want is JsonObject) assertEquals("$name: written back the same", got, FaceDesign.decode(FaceDesign.encode(got!!)))
    }
  }

  @Test fun settingsKeepADesignAndWriteNoFieldForOtherThemes() {
    val s = Settings(themes = STARTER_THEMES + theme)
    val json = SettingsCodec.encode(s)
    assertEquals(s, SettingsCodec.decode(json))
    assertEquals(1, Regex("\"design\":\\{").findAll(json).count())
  }

  @Test fun theLivePartsLandWhereTheyWerePut() {
    val d = draw(1080f, 2400f)
    assertEquals("icons are views, not text", 3, d.opCount)
    assertEquals(listOf("09:05", "Wed 18 Nov", "87%"), d.text.take(3))
    assertEquals(listOf(540f, 720f, 108f, 864f, 972f, 984f), d.points.take(6).map { Math.round(it * 10) / 10f })
    assertEquals(listOf(259.2f, 59.4f, 54f), d.size.take(3).map { Math.round(it * 10) / 10f })
    assertEquals(listOf(972f, 864f, 432f), d.fit.take(3).map { Math.round(it * 10) / 10f })
    assertEquals(listOf(DrawList.CENTRE, DrawList.LEFT, DrawList.RIGHT), d.align.take(3))
    assertEquals(listOf(DrawList.JOST_BOLD, DrawList.REGULAR, DrawList.PLAYFAIR), d.font.take(3))
    assertEquals(listOf(0xFFFFFFFF.toInt(), 0xFF646668.toInt(), 0xFFF2C94C.toInt()), d.color.take(3))
  }

  @Test fun anotherScreenShowsTheWholePageInTheMiddle() {
    val wide = design.place(1080f, 1200f, 0f)
    assertEquals(listOf(0.5f, 270f, 0f), listOf(wide.scale, wide.left, wide.top))
    val tall = design.place(1080f, 2600f, 0f)
    assertEquals(listOf(1f, 0f, 100f), listOf(tall.scale, tall.left, tall.top))
    assertEquals(270f + 540f * 0.5f, draw(1080f, 1200f).points[0], 0.01f)
  }

  // The picture is drawn at this place and then moved by up to the drift, so the page must reach past the screen on every side it fills.
  @Test fun aDriftingPageNeverShowsItsEdgeAndTheTextStaysOnItsPicture() {
    for ((w, h) in listOf(1080f to 2400f, 1440f to 3200f, 720f to 1600f)) for (drift in listOf(0f, 0.031f * w)) {
      val at = design.place(w, h, drift)
      for (dx in listOf(-drift, drift)) for (dy in listOf(-drift, drift)) {
        assertTrue("$w left", at.left + dx <= 0.01f && at.top + dy <= 0.01f)
        assertTrue("$w right", at.left + dx + design.w * at.scale >= w - 0.01f && at.top + dy + design.h * at.scale >= h - 0.01f)
      }
      assertTrue("no larger than the drift needs: ${at.scale * design.w / w}", at.scale * design.w / w < 1.07f)
      // The time was put at the middle of the page, 30% down: it lands on that very spot of the picture.
      val d = DrawList().also { DesignFace(design, drift).draw(input(w, h), it) }
      assertEquals(at.left + 0.5f * design.w * at.scale, d.points[0], 0.05f)
      assertEquals(at.top + 0.3f * design.h * at.scale, d.points[1], 0.05f)
      assertEquals(0.24f * design.w * at.scale, d.size[0], 0.05f)
    }
    // A page of another shape fills one direction only; there it still reaches past both sides.
    val wide = design.place(1080f, 1200f, 33f)
    assertTrue(wide.top <= -33f + 0.01f && wide.top + 2400 * wide.scale >= 1233f - 0.01f)
  }

  @Test fun theClockFollowsTheTwelveHourChoiceAndAnUnknownBatteryIsLeftOut() {
    assertEquals("9:05", draw(1080f, 2400f, h24 = false).text[0])
    assertEquals(listOf("09:05", "Wed 18 Nov"), draw(1080f, 2400f, pct = -1).let { d -> d.text.take(d.opCount) })
  }

  @Test fun everyFontOfTheContractHasItsOwnTwoFiles() {
    val used = FaceDesign.FONTS.flatMap { f -> listOf(400, 700).map { w -> DesignFace.font(time.copy(font = f, weight = w)) } }
    assertEquals(8, used.toSet().size)
    for (i in used) assertTrue(File("src/main/assets/fonts/${DrawList.FONT_FILES[i]}").isFile)
    // The editor's own files, so a clock looks here as it looked there.
    val editor = File("../../../../../packages/design-editor-engine/vendor/fonts")
    val compared = used.map { File(editor, DrawList.FONT_FILES[it]) }.filter { it.isFile }
    for (f in compared) assertTrue(f.name, f.readBytes().contentEquals(File("src/main/assets/fonts/${f.name}").readBytes()))
    assertEquals("all but Atkinson Regular, which comes from packages/ui", 7, compared.size)
  }

  @Test fun aDesignedFaceNeedsItsDesignAndTheGridNeverOffersIt() {
    val ids = Faces.all.map { it().id }.toSet()
    assertFalse(FaceDesign.FACE in ids)
    assertEquals(theme, Themes.usable(theme, ids, photoExists = true))
    val noPicture = Themes.usable(theme, ids, photoExists = false)
    assertEquals("the live parts stay without the picture", FaceDesign.FACE to false, noPicture.face to noPicture.photo)
    assertEquals("big-digits", Themes.usable(theme.copy(design = null), ids, photoExists = true).face)
    assertTrue(Faces.of(theme, 33f) is DesignFace)
    assertEquals("stacked", Faces.of(theme.copy(face = "stacked"), 33f).id)
  }

  @Test fun theIconRowKeepsToItsRoom() {
    // 81 px icons in 110 px cells, 756 px of room: six fit. A narrow room shows fewer, never none.
    assertEquals(6, design.iconsThatFit(icons))
    assertEquals(2, design.iconsThatFit(icons.copy(w = 0.21)))
    assertEquals(1, design.iconsThatFit(icons.copy(w = 0.02)))
  }
}
