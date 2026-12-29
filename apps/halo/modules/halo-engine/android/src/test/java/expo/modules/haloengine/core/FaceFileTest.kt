package expo.modules.haloengine.core

import java.io.File
import java.util.Base64
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The face file Design Editor sends (packages/app-link-contract, "ADD_FACE and the face file"); its own test writes the same example. */
class FaceFileTest {
  private val contract = Json.parseToJsonElement(File("../../../../../packages/app-link-contract/fixtures/face-file.json").readText()).jsonObject
  private val example = contract.getValue("example").jsonObject
  private val limits = contract.getValue("limits").jsonObject

  private fun with(vararg changes: Pair<String, JsonElement?>) = JsonObject(example.toMutableMap().apply { for ((k, v) in changes) if (v == null) remove(k) else put(k, v) }).toString()
  private val face get() = FaceFile.decode(example.toString())!!

  @Test fun theExampleReads() {
    assertEquals("Made-up face", face.name)
    assertEquals(1080 to 2400, face.design.w to face.design.h)
    assertEquals(listOf("time", "date", "battery", "icons"), face.design.parts.map { it.kind })
    assertEquals(FacePart("date", 0.1, 0.36, 0.8, 0.055, "left", "Atkinson Hyperlegible Next", 400, "#646668"), face.design.parts[1])
    assertEquals(0x89.toByte(), face.picture[0])
  }

  @Test fun theLimitsAreTheContractOnes() {
    fun n(k: String) = limits.getValue(k).jsonPrimitive.int
    assertEquals(listOf(n("fileBytes"), n("pictureBytes"), n("parts"), n("pageSide")), listOf(FaceFile.MAX_BYTES, FaceFile.MAX_PICTURE_BYTES, FaceDesign.MAX_PARTS, FaceDesign.MAX_SIDE))
    assertEquals(limits.getValue("fonts").jsonArray.map { it.jsonPrimitive.content }, FaceDesign.FONTS)
  }

  @Test fun anythingElseIsRefused() {
    for (bad in listOf(
      "", "[]", "{", with("kind" to JsonPrimitive("halo-settings")), with("version" to JsonPrimitive(2)), with("version" to JsonPrimitive("1")),
      with("page" to null), with("parts" to null), with("picture" to null), with("picture" to JsonPrimitive("not base64!")),
      with("picture" to JsonPrimitive(Base64.getEncoder().encodeToString("<svg onload=x>".toByteArray()))),
    )) assertNull(bad.take(60), FaceFile.decode(bad))
  }

  @Test fun aNameIsOnePlainLineAndNeverEmpty() {
    fun name(s: String) = FaceFile.decode(with("name" to JsonPrimitive(s)))!!.name
    assertEquals("Two lines", name("Two\nlines"))
    assertEquals("abc", name("a\u202Eb\u202Cc"))
    assertEquals("My face", name(" \n "))
    assertEquals("My face", FaceFile.decode(with("name" to null))!!.name)
    assertEquals(39, name("n".repeat(39) + "\uD83D\uDE00").length)
  }

  @Test fun addingKeepsEveryThemeAndMakesTheFaceReadyToShow() {
    val before = Settings(aod = SettingsAod(themeId = "pulse", slots = listOf(AodSlot("07:00", "glass"))))
    val (after, id) = FaceFile.add(before, face, use = false)!!
    assertEquals(before.themes, after.themes.dropLast(1))
    assertEquals(before.aod, after.aod)
    val t = after.themes.last()
    assertEquals(Theme("face", "Made-up face", FaceDesign.FACE, photo = true, dim = 0.0, edge = ThemeEdge(on = false), design = face.design), t)
    assertEquals("face", id)
    val (again, second) = FaceFile.add(after, face, use = true)!!
    assertEquals("face-2" to "Made-up face (2)", second to again.themes.last().name)
    assertEquals("face-2", again.aod.themeId)
    assertEquals("the time slots stay", before.aod.slots, again.aod.slots)
    assertEquals(again, SettingsCodec.decode(SettingsCodec.encode(again)))
  }

  // Split screen: Halo's own window stays active beside Design Editor and still holds the settings from before the face came.
  @Test fun aFaceAddedBesideAnOpenHaloSurvivesItsNextChange() {
    val old = Settings(aod = SettingsAod(themeId = "pulse"))
    val (stored, id) = FaceFile.add(old, face, use = true)!!
    val added = stored.themes.last()
    val change = old.copy(enabled = false) // written without knowing the face
    val kept = FaceFile.keep(change, added, use = true)
    assertEquals(change.copy(themes = change.themes + added, aod = change.aod.copy(themeId = id)), kept)
    assertEquals("pulse", FaceFile.keep(change, added, use = false).aod.themeId)
    val knows = stored.copy(themes = stored.themes.map { if (it.id == id) it.copy(name = "New name") else it })
    assertEquals("a change that knows the face is written as it is", knows, FaceFile.keep(knows, added, use = true))
  }

  @Test fun keepingAFaceNeverMakesTwentyOneThemesOrPointsAtNone() {
    val (_, id) = FaceFile.add(Settings(), face, use = true)!!
    val added = FaceFile.theme(id, face)
    fun doc(n: Int) = Settings(themes = List(n) { Theme("t$it", "T$it", "stacked") }, aod = SettingsAod(themeId = "t0"))
    assertEquals("a full list stays as it was written", doc(20), FaceFile.keep(doc(20), added, use = true))
    for (n in listOf(1, 19, 20)) for (use in listOf(true, false)) {
      val kept = FaceFile.keep(doc(n), added, use)
      assertTrue("$n", kept.themes.size <= SettingsFile.MAX_THEMES && kept.themes.any { it.id == kept.aod.themeId })
    }
  }

  @Test fun twentyThemesAreTheMost() {
    val full = Settings(themes = List(20) { Theme("t$it", "T$it", "stacked") })
    assertNull(FaceFile.add(full, face, use = true))
  }

  @Test fun theScreenSaysWhenTheFaceWillNotShowYet() {
    val on = Settings(aod = SettingsAod(enabled = true))
    assertNull(FaceFile.note(on))
    assertEquals("The always-on screen is off. Turn it on in Halo, under Screen.", FaceFile.note(Settings()))
    assertEquals("Your time slots still choose the theme. Pick this face in a slot to see it.", FaceFile.note(on.copy(aod = on.aod.copy(slots = listOf(AodSlot("07:00", "glass"))))))
  }

  @Test fun onlyAFileOfTheAppThatAskedIsRead() {
    val owners = mapOf("com.haroon.designeditor.files" to "com.haroon.designeditor", "com.haroon.halo.applink" to "com.haroon.halo", "media" to "com.android.providers.media")
    fun ok(scheme: String?, authority: String?, caller: String? = "com.haroon.designeditor") = FaceFile.mayRead(scheme, authority, caller) { owners[it] }
    assertTrue(ok("content", "com.haroon.designeditor.files"))
    assertFalse("a file of Halo's own", ok("content", "com.haroon.halo.applink"))
    assertFalse("another app's file", ok("content", "media"))
    assertFalse(ok("file", null))
    assertFalse(ok("content", "0@com.haroon.designeditor.files"))
    assertFalse(ok("content", "com.haroon.designeditor.files", caller = null))
  }

  @Test fun aDesignTravelsInASettingsFile() {
    val (s, _) = FaceFile.add(Settings(), face, use = true)!!
    val jpeg = byteArrayOf(0xFF.toByte(), 0xD8.toByte(), 0xFF.toByte(), 0xE0.toByte(), 1)
    val back = SettingsFile.decode(SettingsFile.encode(s, mapOf("face" to jpeg), 1L))!!
    assertEquals(face.design, back.settings.themes.last().design)
    val plan = SettingsFile.plan(Settings(), back)
    assertEquals(face.design, plan.settings.themes.last().design)
    assertNotNull(plan.photos["face"])
  }
}
