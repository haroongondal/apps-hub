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
    assertEquals(TileMode.ON, QuickTiles.mode(QuickTile.LIGHTS, lightsOn, true, true))
    assertEquals(TileMode.OFF, QuickTiles.mode(QuickTile.AOD, lightsOn, true, true))
    assertEquals(TileMode.OFF, QuickTiles.mode(QuickTile.LIGHTS, aodOn, true, true))
    assertEquals(TileMode.ON, QuickTiles.mode(QuickTile.AOD, aodOn, true, true))
  }

  @Test
  fun defaultsMatchAFreshInstall() {
    val d = SettingsCodec.decode("{}")
    assertEquals(TileMode.ON, QuickTiles.mode(QuickTile.LIGHTS, d, true, true))
    assertEquals(TileMode.OFF, QuickTiles.mode(QuickTile.AOD, d, true, true))
  }

  @Test
  fun missingOverlayMeansSetupWhateverTheSwitch() {
    for (s in listOf(lightsOn, aodOn)) {
      for (t in QuickTile.entries) {
        assertEquals(TileMode.SETUP, QuickTiles.mode(t, s, false, true))
        assertSame(TileTap.OpenApp, QuickTiles.tap(t, s, false, true))
      }
    }
  }

  @Test
  fun lookHasSentenceCaseLabelsAndPlainSubtitles() {
    assertEquals(TileLook(TileMode.ON, "Edge lights", "On"), QuickTiles.look(QuickTile.LIGHTS, lightsOn, true, true))
    assertEquals(TileLook(TileMode.OFF, "Always-on screen", "Off"), QuickTiles.look(QuickTile.AOD, lightsOn, true, true))
    assertEquals(TileLook(TileMode.SETUP, "Edge lights", "Set up in Halo"), QuickTiles.look(QuickTile.LIGHTS, lightsOn, false, true))
  }

  @Test
  fun aTileSaysOnOnlyWhileHaloRuns() {
    for ((t, s) in listOf(QuickTile.LIGHTS to lightsOn, QuickTile.AOD to aodOn)) {
      assertEquals(TileMode.OFF, QuickTiles.mode(t, s, true, false))
      assertEquals("Stopped", QuickTiles.look(t, s, true, false).subtitle)
    }
    assertEquals("a switch that is off is just off", "Off", QuickTiles.look(QuickTile.AOD, lightsOn, true, false).subtitle)
  }

  @Test
  fun aTapOnAStoppedTileStartsHaloAndKeepsTheSwitchOn() {
    assertSame(TileTap.Start, QuickTiles.tap(QuickTile.LIGHTS, lightsOn, true, false))
    assertSame(TileTap.Start, QuickTiles.tap(QuickTile.AOD, aodOn, true, false))
    assertSame("setup still comes first", TileTap.OpenApp, QuickTiles.tap(QuickTile.LIGHTS, lightsOn, false, false))
    val on = QuickTiles.tap(QuickTile.AOD, lightsOn, true, false) as TileTap.Write
    assertTrue("a tile that is switched off is switched on", on.settings.aod.enabled)
  }

  @Test
  fun lightsTapFlipsOnlyEnabled() {
    val w = QuickTiles.tap(QuickTile.LIGHTS, lightsOn, true, true) as TileTap.Write
    assertFalse(w.settings.enabled)
    assertEquals(lightsOn.copy(enabled = false), w.settings)
    val back = QuickTiles.tap(QuickTile.LIGHTS, w.settings, true, true) as TileTap.Write
    assertEquals(lightsOn, back.settings)
  }

  @Test
  fun aodTapFlipsOnlyAodEnabled() {
    val w = QuickTiles.tap(QuickTile.AOD, aodOn, true, true) as TileTap.Write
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
