package expo.modules.haloengine.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Test

// Halo's stored settings JSON as earlier builds wrote it (each stage added a section), read by today's codec: the owner's
// choices stay, every newer section reads as its default, and the switches that read other apps stay off.
class SettingsUpgradeTest {
  // Stage 1 (lights only): no notify, rules, aod, themes or links.
  private val stage1 = """{"version":1,"enabled":true,"pattern":"comet","params":{"thickness":9,"speed":0.8,"spread":0.3,"glow":0.9,
    "padding":4,"roundness":1.2,"mirrored":true,"clockwise":false},"colors":{"source":"palette","palette":["#ff0000","#00ff00"]},
    "edges":{"auto":false,"corners":[40,40,60,60],"insets":[0,24,0,0]}}"""

  // Stage 3 (notifications, rules and the first always-on screen): no dots, charge effect, slots, themes or links.
  private val stage3 = """{"version":1,"enabled":false,"pattern":"pulse-ring","notify":{"enabled":true,"apps":{"com.whatsapp":{"on":true,"colour":"#25d366"},
    "com.instagram.android":{"on":false}},"defaultOn":false,"style":"sweep","repeat":3,"durationMs":2500,"reminderMin":5,"wakeScreen":true,
    "quiet":{"on":true,"start":"23:30","end":"06:15"}},"rules":{"apps":["com.netflix.mediaclient"],"fullscreen":false,"landscape":true,"calls":false,
    "batterySaver":false,"pocket":true},"aod":{"enabled":true,"timeoutSec":null,"trigger":"charging","schedule":{"on":true,"start":"01:00","end":"06:00"},
    "themeId":"glass"}}"""

  @Test fun stage1KeepsTheLightsAndDefaultsEverythingAddedSince() {
    val s = SettingsCodec.decode(stage1)
    assertEquals(SettingsParams(9.0, 0.8, 0.3, 0.9, 4.0, 1.2, mirrored = true, clockwise = false), s.params)
    assertEquals(SettingsColors(ColorSource.PALETTE, listOf("#FF0000", "#00FF00")), s.colors)
    assertEquals(SettingsEdges(false, listOf(40, 40, 60, 60), listOf(0, 24, 0, 0)), s.edges)
    assertEquals("comet", s.pattern)
    val d = Settings()
    assertEquals(d.notify, s.notify)
    assertEquals(d.rules, s.rules)
    assertEquals(d.aod, s.aod)
    assertFalse("the always-on screen stays off until the owner turns it on", s.aod.enabled)
    assertEquals(STARTER_THEMES, s.themes)
    assertEquals(SettingsLinks(), s.links)
  }

  @Test fun stage3KeepsNotificationsRulesAndTheAlwaysOnChoices() {
    val s = SettingsCodec.decode(stage3)
    assertFalse(s.enabled)
    assertEquals(AppNotify(true, "#25D366", null), s.notify.apps["com.whatsapp"])
    assertEquals(AppNotify(false, null, null), s.notify.apps["com.instagram.android"])
    assertEquals(SettingsQuiet(true, "23:30", "06:15"), s.notify.quiet)
    assertEquals(listOf(false, "sweep", 3, 2500, 5, true), listOf(s.notify.defaultOn, s.notify.style, s.notify.repeat, s.notify.durationMs, s.notify.reminderMin, s.notify.wakeScreen))
    assertEquals(SettingsRules(listOf("com.netflix.mediaclient"), false, true, false, false, true), s.rules)
    assertEquals(null, s.aod.timeoutSec) // "never stop" survives: JSON null is not the default
    assertEquals(AodTrigger.CHARGING, s.aod.trigger)
    assertEquals(AodSchedule(true, "01:00", "06:00"), s.aod.schedule)
    assertEquals("glass", s.aod.themeId)
    // Added later, at their defaults.
    assertEquals(AodDots(), s.aod.dots)
    assertEquals(ChargeEffect.SWEEP, s.aod.chargeEffect)
    assertEquals(emptyList<AodSlot>(), s.aod.slots)
    assertEquals(STARTER_THEMES, s.themes)
    assertEquals(SettingsLinks(), s.links)
  }

  @Test fun anUpgradedSettingsBlobRoundTripsUnchangedOnTheNextSave() {
    for (old in listOf(stage1, stage3)) {
      val once = SettingsCodec.decode(old)
      assertEquals(once, SettingsCodec.decode(SettingsCodec.encode(once)))
    }
  }

  @Test fun aStage3SettingsFileStillImportsAndKeepsThePhonesLinkSwitches() {
    val file = """{"kind":"halo-settings","version":1,"exportedAt":1764000000000,"settings":$stage3,"photos":{}}"""
    val data = SettingsFile.decode(file)
    assertNotNull(data)
    val phone = Settings(links = SettingsLinks(shieldPulse = true, briefing = true))
    val plan = SettingsFile.plan(phone, data!!)
    assertEquals(phone.links, plan.settings.links)
    assertEquals(SettingsRules(listOf("com.netflix.mediaclient"), false, true, false, false, true), plan.settings.rules)
    assertEquals("glass", plan.settings.aod.themeId)
    assertEquals(STARTER_THEMES, plan.settings.themes) // the file's starter themes are the phone's: nothing added twice
  }
}
