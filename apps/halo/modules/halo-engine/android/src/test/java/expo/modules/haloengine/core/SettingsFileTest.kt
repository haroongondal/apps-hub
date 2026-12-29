package expo.modules.haloengine.core

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.Base64

class SettingsFileTest {
  private val jpeg = byteArrayOf(0xFF.toByte(), 0xD8.toByte(), 0xFF.toByte(), 0xE0.toByte(), 1, 2, 3, 4)
  private val allOn = SettingsLinks(shieldPulse = true, waitingPulse = true, waitingAod = true, bubble = true, briefing = true, briefingPrivate = true)
  private val sunset = Theme("sunset", "Sunset", "orbit", photo = true, dim = 0.3)

  private fun file(s: Settings, photos: Map<String, ByteArray> = emptyMap()) = SettingsFile.decode(SettingsFile.encode(s, photos, 1L))!!

  @Test fun aRoundTripKeepsSettingsThemesAndPhotos() {
    val s = Settings(enabled = false, pattern = "comet", aod = SettingsAod(enabled = true, themeId = "sunset"), themes = STARTER_THEMES + sunset)
    val f = file(s, mapOf("sunset" to jpeg))
    assertEquals(s.copy(links = SettingsLinks()), f.settings)
    assertArrayEquals(jpeg, f.photos["sunset"])
  }

  @Test fun theFileNeverHoldsALinkSwitchOn() {
    val json = SettingsFile.encode(Settings(links = allOn), emptyMap(), 1L)
    val links = Json.parseToJsonElement(json).jsonObject["settings"]!!.jsonObject["links"]!!.jsonObject
    assertTrue(links.values.all { it.jsonPrimitive.content == "false" })
  }

  @Test fun importedLinkSwitchesArriveOffAndThePhonesOwnStay() {
    // A hand-edited file that switches every link on.
    val doc = Json.parseToJsonElement(SettingsCodec.encode(Settings(links = allOn))) as JsonObject
    val json = """{"kind":"halo-settings","version":1,"settings":$doc,"photos":{}}"""
    val f = SettingsFile.decode(json)!!
    assertEquals(SettingsLinks(), f.settings.links)
    assertEquals(SettingsLinks(), SettingsFile.plan(Settings(), f).settings.links)
    val mine = SettingsLinks(briefing = true)
    assertEquals(mine, SettingsFile.plan(Settings(links = mine), f).settings.links)
  }

  @Test fun aPhotoFlagWithoutAPhotoIsDropped() {
    val f = file(Settings(themes = listOf(sunset)))
    assertFalse(f.settings.themes.single().photo)
    assertTrue(f.photos.isEmpty())
  }

  @Test fun onlyJpegBase64WithinTheLimitIsAPhoto() {
    val enc = Base64.getEncoder()
    assertArrayEquals(jpeg, SettingsFile.photo(enc.encodeToString(jpeg)))
    assertNull("PNG", SettingsFile.photo(enc.encodeToString(byteArrayOf(0x89.toByte(), 'P'.code.toByte(), 'N'.code.toByte(), 'G'.code.toByte()))))
    assertNull("not base64", SettingsFile.photo("@@@@"))
    assertNull("empty", SettingsFile.photo(""))
    val huge = ByteArray(SettingsFile.MAX_PHOTO_BYTES + 1).also { it[0] = 0xFF.toByte(); it[1] = 0xD8.toByte(); it[2] = 0xFF.toByte() }
    assertNull("too big", SettingsFile.photo(enc.encodeToString(huge)))
    val doc = SettingsCodec.encode(Settings(themes = listOf(sunset)))
    val bad = SettingsFile.decode("""{"kind":"halo-settings","version":1,"settings":$doc,"photos":{"sunset":"iVBORw0KGgo="}}""")!!
    assertFalse(bad.settings.themes.single().photo)
  }

  @Test fun anythingElseIsNotAHaloFile() {
    for (json in listOf("", "[]", "{}", "NaN", """{"kind":"other","version":1,"settings":{}}""", """{"kind":"halo-settings","version":2,"settings":{}}""",
      """{"kind":"halo-settings","version":"1","settings":{}}""", """{"kind":"halo-settings","version":1}""", """{"kind":"halo-settings","version":1,"settings":[]}""")) {
      assertNull(json, SettingsFile.decode(json))
    }
  }

  @Test fun nanAndInfinityInAFileFallBackToTheDefaults() {
    val json = """{"kind":"halo-settings","version":1,"settings":{"params":{"thickness":NaN,"speed":Infinity},"notify":{"repeat":NaN,"durationMs":-Infinity},
      "aod":{"timeoutSec":NaN},"themes":[{"id":"x","name":"X","dim":NaN,"brightness":Infinity}]},"photos":{}}"""
    val s = SettingsFile.decode(json)!!.settings
    val d = Settings()
    assertEquals(d.params.thickness, s.params.thickness, 0.0)
    assertEquals(d.params.speed, s.params.speed, 0.0)
    assertEquals(d.notify.repeat, s.notify.repeat)
    assertEquals(d.notify.durationMs, s.notify.durationMs)
    assertEquals(d.aod.timeoutSec, s.aod.timeoutSec)
    assertEquals(0.5, s.themes.single().dim, 0.0)
    assertEquals(0.02, s.themes.single().brightness, 0.0)
  }

  @Test fun aNameClashKeepsBothAndAddsANumber() {
    val mine = Theme("evening", "Evening", "big-digits")
    val theirs = Theme("evening", "Evening", "orbit")
    val p = SettingsFile.plan(Settings(themes = listOf(mine)), file(Settings(themes = listOf(theirs, theirs.copy(id = "evening-b", dim = 0.7)))))
    assertEquals(listOf("Evening", "Evening (2)", "Evening (3)"), p.settings.themes.map { it.name })
    assertEquals(listOf("evening", "evening-2", "evening-b"), p.settings.themes.map { it.id })
    assertEquals("big-digits", p.settings.themes.first().face)
    assertTrue(p.changes.contains("Adds theme Evening (2)."))
  }

  @Test fun aLongNameStaysWithinFortyCharacters() {
    val long = "A".repeat(40)
    val p = SettingsFile.plan(Settings(themes = listOf(Theme("a", long, "orbit"))), file(Settings(themes = listOf(Theme("a", long, "stacked")))))
    val added = p.settings.themes.last()
    assertEquals("A".repeat(36) + " (2)", added.name)
    assertTrue(added.id.length <= 40 && Themes.validId(added.id))
  }

  @Test fun aThemeAlreadyHereIsNotAddedTwice() {
    val p = SettingsFile.plan(Settings(), file(Settings()))
    assertEquals(STARTER_THEMES, p.settings.themes)
    assertTrue(p.changes.isNotEmpty() && p.changes.all { "already here" in it })
  }

  @Test fun themesStopAtTwenty() {
    val many = (1..19).map { Theme("t$it", "T$it", "orbit", dim = it / 100.0) }
    val p = SettingsFile.plan(Settings(themes = many), file(Settings(themes = listOf(Theme("x", "X", "orbit", dim = 0.5), Theme("y", "Y", "orbit", dim = 0.6)))))
    assertEquals(20, p.settings.themes.size)
    assertEquals("X", p.settings.themes.last().name)
    assertTrue(p.changes.contains("Theme Y is not added: Halo keeps at most 20 themes."))
  }

  @Test fun photosAndTheAlwaysOnThemeFollowTheNewIds() {
    val here = Theme("sunset", "Sunset", "big-digits")
    val incoming = Settings(aod = SettingsAod(themeId = "sunset", slots = listOf(AodSlot("07:00", "sunset"), AodSlot("22:00", "gone"))), themes = listOf(sunset))
    val p = SettingsFile.plan(Settings(themes = listOf(here)), file(incoming, mapOf("sunset" to jpeg)))
    val added = p.settings.themes.last()
    assertEquals("sunset-2", added.id)
    assertTrue(added.photo)
    assertArrayEquals(jpeg, p.photos["sunset-2"])
    assertEquals("sunset-2", p.settings.aod.themeId)
    assertEquals(listOf(AodSlot("07:00", "sunset-2")), p.settings.aod.slots)
    assertTrue(p.changes.contains("Adds theme Sunset (2) with its photo."))
  }

  @Test fun theChangesListSaysWhatTurnsOnAndOff() {
    val now = Settings()
    val next = now.copy(enabled = false, aod = now.aod.copy(enabled = true), notify = now.notify.copy(repeat = 4), rules = now.rules.copy(pocket = true))
    val lines = SettingsFile.changes(now, next)
    assertEquals(listOf("Edge lights turn off.", "Notification flash settings change.", "When to hide the lights changes.", "The always-on screen turns on."), lines)
    assertTrue(SettingsFile.changes(now, now).isEmpty())
  }

  @Test fun theFileNameCarriesTheDate() {
    assertEquals("halo-settings-2026-12-02.json", SettingsFile.fileName("2026-12-02"))
    assertNotNull(SettingsFile.decode(SettingsFile.encode(Settings(), emptyMap(), 0L)))
  }

  @Test
  fun theBatteryPageNeverTravels() {
    val mine = SettingsBattery(enabled = true, unplugAt = 90, newMah = 4321)
    val json = SettingsFile.encode(Settings(battery = mine), emptyMap(), 1L)
    assertTrue("no size, level or switch of it is in the file", !json.contains("4321") && !json.contains("\"unplugAt\":90"))
    val hand = SettingsFile.decode(json.replace("\"unplugAt\":80", "\"unplugAt\":55"))!!
    assertEquals("an import keeps the phone's own", mine, SettingsFile.plan(Settings(battery = mine), hand).settings.battery)
    assertEquals(SettingsBattery(), SettingsFile.plan(Settings(), hand).settings.battery)
  }

  @Test fun aFileTooBigToReadBackIsNeverMade() {
    val s = Settings(themes = List(3) { Theme("p$it", "P$it", "stacked", photo = true) })
    val photos = s.themes.associate { it.id to jpeg + ByteArray(3000) }
    val fits = SettingsFile.encode(s, photos, 1L).toByteArray().size
    assertEquals(3, SettingsFile.decode(String(SettingsFile.bytes(s, photos, 1L, max = fits)!!))!!.photos.size)
    assertNull(SettingsFile.bytes(s, photos, 1L, max = fits - 1))
    // The real limit is the one an import reads up to: ten photos of 3 MB are more than it takes.
    val many = Settings(themes = List(10) { Theme("p$it", "P$it", "stacked", photo = true) })
    val big = ByteArray(3 * 1024 * 1024)
    assertNull(SettingsFile.bytes(many, many.themes.associate { it.id to big }, 1L))
  }
}
