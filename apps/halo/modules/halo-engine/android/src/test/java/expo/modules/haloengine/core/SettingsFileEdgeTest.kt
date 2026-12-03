package expo.modules.haloengine.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Wave 7: hand-edited or hostile settings files. */
class SettingsFileEdgeTest {
  private val allOn = SettingsLinks(shieldPulse = true, waitingPulse = true, waitingAod = true, bubble = true, briefing = true, briefingPrivate = true)

  private fun wrap(settings: String, photos: String = "{}") = """{"kind":"halo-settings","version":1,"exportedAt":1,"settings":$settings,"photos":$photos}"""

  // Wave 16: a theme name is the one free text a file carries, and it shows on the screen that asks before applying.
  @Test fun aThemeNameFromAFileLosesControlDirectionTagAndLineCharactersButKeepsJoiners() {
    val themes = """[{"id":"a","name":"Bill\u202Efdp\u0000\u2028x"},{"id":"b","name":"\u0000\u2066"},{"id":"c","name":"t\uDB40\uDC41\uD800\u200D\uD83D\uDE00"}]"""
    val f = SettingsFile.decode(wrap("""{"themes":$themes}"""))!!
    assertEquals(listOf("Billfdp x", "b", "t\u200D\uD83D\uDE00"), f.settings.themes.map { it.name })
    assertTrue(SettingsFile.plan(Settings(), f).changes.none { line -> line.any { it.code < 0x20 || it == '\u202E' } })
  }

  @Test fun aHandWrittenFileThatTurnsEveryLinkSwitchOnImportsWithThePhonesOwnSwitches() {
    val links = """{"shieldPulse":true,"waitingPulse":true,"waitingAod":true,"bubble":true,"briefing":true,"briefingPrivate":true}"""
    val f = SettingsFile.decode(wrap("""{"links":$links,"aod":{"enabled":true,"links":$links},"themes":[{"id":"a","name":"A","face":"orbit","links":$links}]}"""))
    assertNotNull(f)
    assertEquals(SettingsLinks(), f!!.settings.links)
    assertEquals(SettingsLinks(), SettingsFile.plan(Settings(), f).settings.links)
    val phone = Settings(links = SettingsLinks(briefing = true))
    assertEquals(phone.links, SettingsFile.plan(phone, f).settings.links)
    assertFalse(SettingsFile.encode(Settings(links = allOn), emptyMap(), 1L).contains("true,\"briefingPrivate\":true"))
  }

  @Test fun deeplyNestedHugeOrWrongTypedFilesAreRefusedOrDefaultedWithoutThrowing() {
    val deep = "[".repeat(100_000) + "]".repeat(100_000)
    assertNull(SettingsFile.decode(deep))
    // Refused or read as no themes: either way it never throws.
    SettingsFile.decode(wrap("""{"themes":${"[".repeat(5_000)}${"]".repeat(5_000)}}"""))
    assertEquals(Settings(), SettingsCodec.decode(deep))
    assertNull(SettingsFile.decode(wrap("[]")))
    assertNull(SettingsFile.decode("""{"kind":"halo-settings","version":"1","settings":{}}"""))
    assertNull(SettingsFile.decode("""{"kind":"halo-settings","version":2,"settings":{}}"""))
    val huge = SettingsFile.decode(wrap("""{"themes":[{"id":"a","name":"${"x".repeat(1_000_000)}","face":"orbit"}]}"""))!!
    assertEquals(40, huge.settings.themes.single().name.length)
  }

  @Test fun urduAndEmojiNamesThatClashGetANumberWithinFortyCharacters() {
    val urdu = "رات کا منظر"
    val long = "ب".repeat(35) + "😀😀"
    val here = Settings(themes = listOf(Theme("a", urdu, "orbit"), Theme("b", long, "orbit")))
    val incoming = Settings(themes = listOf(Theme("c", urdu, "stacked"), Theme("d", long, "stacked")))
    val p = SettingsFile.plan(here, SettingsFile.decode(SettingsFile.encode(incoming, emptyMap(), 1L))!!)
    val names = p.settings.themes.map { it.name }
    assertTrue(names.toString(), "$urdu (2)" in names)
    val cut = names.last()
    assertTrue(cut, cut.endsWith(" (2)") && cut.length <= 40)
    assertFalse("no lone surrogate", cut.any { it.isSurrogate() } && !cut.zipWithNext().any { (a, b) -> a.isHighSurrogate() && b.isLowSurrogate() })
    assertFalse(cut.last { it != ' ' && it != '(' && it != ')' && !it.isDigit() }.isHighSurrogate())
  }

  @Test fun moreThanTwentyThemesInAFileStopAtTwentyAndTheAlwaysOnThemeFallsBack() {
    val themes = (1..25).joinToString(",") { """{"id":"t$it","name":"T$it","face":"orbit","dim":${it / 100.0}}""" }
    val f = SettingsFile.decode(wrap("""{"aod":{"themeId":"t25","slots":[{"start":"07:00","themeId":"t25"}]},"themes":[$themes]}"""))!!
    assertEquals(20, f.settings.themes.size)
    val p = SettingsFile.plan(Settings(), f)
    assertEquals(20, p.settings.themes.size)
    assertEquals(Settings().aod.themeId, p.settings.aod.themeId)
    assertTrue(p.settings.aod.slots.isEmpty())
    assertTrue(p.settings.themes.map { it.id }.contains(p.settings.aod.themeId))
  }

  @Test fun aPhotoUnderAnotherThemesIdOrAThemeWithoutPhotoFlagIsNotTaken() {
    val jpeg = java.util.Base64.getEncoder().encodeToString(byteArrayOf(0xFF.toByte(), 0xD8.toByte(), 0xFF.toByte(), 0xE0.toByte()))
    val f = SettingsFile.decode(wrap("""{"themes":[{"id":"a","name":"A","face":"orbit","photo":false}]}""", """{"a":"$jpeg","../../x":"$jpeg"}"""))!!
    assertTrue(f.photos.isEmpty())
    assertFalse(f.settings.themes.single().photo)
  }

  // The first import renamed a clashing theme to "Night (2)"; importing the same file again added "Night (3)", and so on.
  @Test fun importingTheSameFileTwiceAddsNothingTheSecondTime() {
    val here = Settings(themes = listOf(Theme("night", "Night", "big-digits")))
    val file = SettingsFile.decode(SettingsFile.encode(Settings(themes = listOf(Theme("night", "Night", "orbit"), Theme("calm", "Calm", "stacked"))), emptyMap(), 1L))!!
    val once = SettingsFile.plan(here, file).settings
    assertEquals(listOf("Night", "Night (2)", "Calm"), once.themes.map { it.name })
    val twice = SettingsFile.plan(once, file)
    assertEquals(once.themes, twice.settings.themes)
    assertTrue(twice.changes.toString(), twice.changes.contains("Theme Night is already here as Night (2), so it is not added again."))
    assertTrue(twice.changes.contains("Theme Calm is already here, so it is not added again."))
  }

  @Test fun aThemeWithTheSameLookButAnotherNameMapsTheAlwaysOnThemeToTheOneHere() {
    val here = Settings(themes = listOf(Theme("mine", "My night", "orbit")))
    val incoming = Settings(aod = SettingsAod(themeId = "night"), themes = listOf(Theme("night", "Night", "orbit")))
    val p = SettingsFile.plan(here, SettingsFile.decode(SettingsFile.encode(incoming, emptyMap(), 1L))!!)
    assertEquals(listOf("mine"), p.settings.themes.map { it.id })
    assertEquals("mine", p.settings.aod.themeId)
  }
}
