package expo.modules.haloengine.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test

class QuickTilesTest {
  private val lightsOn = Settings(enabled = true, aod = SettingsAod(enabled = false))
  private val aodOn = Settings(enabled = false, aod = SettingsAod(enabled = true, timeoutSec = 300, themeId = "pulse"))

  @Test
  fun stateFollowsTheStoredSwitch() {
    assertEquals(TileMode.ON, QuickTiles.mode(QuickTile.LIGHTS, lightsOn, true))
    assertEquals(TileMode.OFF, QuickTiles.mode(QuickTile.AOD, lightsOn, true))
    assertEquals(TileMode.OFF, QuickTiles.mode(QuickTile.LIGHTS, aodOn, true))
    assertEquals(TileMode.ON, QuickTiles.mode(QuickTile.AOD, aodOn, true))
  }

  @Test
  fun defaultsMatchAFreshInstall() {
    val d = SettingsCodec.decode("{}")
    assertEquals(TileMode.ON, QuickTiles.mode(QuickTile.LIGHTS, d, true))
    assertEquals(TileMode.OFF, QuickTiles.mode(QuickTile.AOD, d, true))
  }

  @Test
  fun missingOverlayMeansSetupWhateverTheSwitch() {
    for (s in listOf(lightsOn, aodOn)) {
      for (t in QuickTile.entries) {
        assertEquals(TileMode.SETUP, QuickTiles.mode(t, s, false))
        assertSame(TileTap.OpenApp, QuickTiles.tap(t, s, false))
      }
    }
  }

  @Test
  fun lookHasSentenceCaseLabelsAndPlainSubtitles() {
    assertEquals(TileLook(TileMode.ON, "Edge lights", "On"), QuickTiles.look(QuickTile.LIGHTS, lightsOn, true))
    assertEquals(TileLook(TileMode.OFF, "Always-on screen", "Off"), QuickTiles.look(QuickTile.AOD, lightsOn, true))
    assertEquals(TileLook(TileMode.SETUP, "Edge lights", "Set up in Halo"), QuickTiles.look(QuickTile.LIGHTS, lightsOn, false))
  }

  @Test
  fun lightsTapFlipsOnlyEnabled() {
    val w = QuickTiles.tap(QuickTile.LIGHTS, lightsOn, true) as TileTap.Write
    assertFalse(w.settings.enabled)
    assertEquals(lightsOn.copy(enabled = false), w.settings)
    val back = QuickTiles.tap(QuickTile.LIGHTS, w.settings, true) as TileTap.Write
    assertEquals(lightsOn, back.settings)
  }

  @Test
  fun aodTapFlipsOnlyAodEnabled() {
    val w = QuickTiles.tap(QuickTile.AOD, aodOn, true) as TileTap.Write
    assertFalse(w.settings.aod.enabled)
    assertEquals(aodOn.copy(aod = aodOn.aod.copy(enabled = false)), w.settings)
    assertEquals(300, w.settings.aod.timeoutSec)
    assertEquals("pulse", w.settings.aod.themeId)
    val on = QuickTiles.flip(QuickTile.AOD, lightsOn)
    assertTrue(on.aod.enabled)
    assertTrue(on.enabled)
  }

  @Test
  fun flippedSettingsSurviveTheCodecUnchanged() {
    // The tile stores through SettingsStore.write, which decodes and encodes; nothing else may move.
    val stored = SettingsCodec.decode(
      """{"enabled":true,"pattern":"aurora","notify":{"repeat":4},"aod":{"enabled":false,"themeId":"glass"},"links":{"bubble":true}}""",
    )
    for (t in QuickTile.entries) {
      val next = QuickTiles.flip(t, stored)
      val round = SettingsCodec.decode(SettingsCodec.encode(next))
      assertEquals(next, round)
      assertEquals(!QuickTiles.isOn(t, stored), QuickTiles.isOn(t, round))
      assertEquals("aurora", round.pattern)
      assertEquals(4, round.notify.repeat)
      assertTrue(round.links.bubble)
    }
  }
}
