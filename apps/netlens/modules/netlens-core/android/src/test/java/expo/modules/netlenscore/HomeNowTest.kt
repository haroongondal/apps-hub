package expo.modules.netlenscore

import java.io.File
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.long
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class HomeNowTest {
  private val t = 1_764_000_000_000L
  private val home = "net_home"
  private val handle = 4_321L
  private val up: (Long) -> Boolean = { it == handle }

  private fun fixture(name: String): JsonObject {
    val f = File("../../../../../packages/core/fixtures/$name")
    assertTrue("fixture not found from ${File(".").absoluteFile}", f.isFile)
    return Json.parseToJsonElement(f.readText()).jsonObject
  }

  private fun matched(at: Long = t) = HomeNow.record(null, home, handle, at)

  @Test fun columnsPathAndCapEqualTheShare() {
    val s = fixture("home-now.share.json")
    assertEquals(s.getValue("columns").jsonArray.map { it.jsonPrimitive.content }, HomeNow.COLUMNS.toList())
    assertEquals(s.getValue("path").jsonPrimitive.content, HomeNow.PATH)
    assertEquals(s.getValue("authority").jsonPrimitive.content, "com.haroon.netlens.applink")
    assertTrue(HomeNow.LIMIT <= s.getValue("maxRows").jsonPrimitive.int)
  }

  @Test fun maxAgeEqualsTheRulesFixture() {
    assertEquals(fixture("home-now.rules.json").getValue("maxAgeMs").jsonPrimitive.long, HomeNow.MAX_AGE_MS)
  }

  @Test fun nothingIsServedWhileEitherSwitchIsOffOrNoHomeIsSaved() {
    val c = matched()
    assertTrue(HomeNow.rows(share = false, homeNow = true, homeId = home, check = c, now = t, connected = up).isEmpty())
    assertTrue(HomeNow.rows(share = true, homeNow = false, homeId = home, check = c, now = t, connected = up).isEmpty())
    assertTrue(HomeNow.rows(share = true, homeNow = true, homeId = null, check = c, now = t, connected = up).isEmpty())
  }

  @Test fun theMatchedConnectionStillUpAndFreshIsHome() {
    val c = matched()
    val rows = HomeNow.rows(true, true, home, c, t + 60_000, up)
    assertEquals(1, rows.size)
    assertEquals(listOf<Any>(1, t, t), rows[0].toList())
    assertEquals(HomeNow.COLUMNS.size, rows[0].size)
  }

  @Test fun anotherRouterAtTheSameAddressNeverMatchesSoTheCheckIsZero() {
    // homeLan found no Wi-Fi whose router gave the pinned ID: no handle.
    val c = HomeNow.record(null, home, null, t)
    assertFalse(c.onHome)
    assertEquals(listOf<Any>(0, t, t), HomeNow.rows(true, true, home, c, t, up)[0].toList())
  }

  @Test fun aCheckOlderThanThirtyMinutesOrFromTheFutureIsZero() {
    val c = matched()
    assertTrue(HomeNow.onHome(home, c, t + HomeNow.MAX_AGE_MS, up))
    assertFalse(HomeNow.onHome(home, c, t + HomeNow.MAX_AGE_MS + 1, up))
    assertFalse("a clock set back", HomeNow.onHome(home, c, t - 1, up))
    assertEquals(0, HomeNow.rows(true, true, home, c, t + HomeNow.MAX_AGE_MS + 1, up)[0][0])
  }

  @Test fun aDroppedOrReplacedConnectionIsZeroAtOnce() {
    val c = matched()
    assertFalse("left home or reconnected: the old handle is gone", HomeNow.onHome(home, c, t + 1, connected = { false }))
    assertFalse("another Wi-Fi has another handle", HomeNow.onHome(home, c, t + 1, connected = { it == handle + 1 }))
  }

  @Test fun aFailingConnectivityLookupIsZero() {
    assertFalse(HomeNow.onHome(home, matched(), t + 1, connected = { throw SecurityException("no") }))
  }

  @Test fun aCheckOfAnotherSavedHomeIsZero() {
    val c = matched()
    assertFalse(HomeNow.onHome("net_other", c, t + 1, up))
    assertEquals(listOf<Any>(0, 0L, 0L), HomeNow.rows(true, true, "net_other", c, t + 1, up)[0].toList())
  }

  @Test fun noCheckYetIsZeroWithUnknownTimes() {
    assertEquals(listOf<Any>(0, 0L, 0L), HomeNow.rows(true, true, home, null, t, up)[0].toList())
  }

  @Test fun sinceStaysWhileTheSameConnectionKeepsAnsweringAndMovesOnAFlipOrANewConnection() {
    val first = matched()
    val again = HomeNow.record(first, home, handle, t + 15 * 60_000)
    assertEquals(t, again.since)
    assertEquals(t + 15 * 60_000, again.checkedAt)
    val reconnected = HomeNow.record(again, home, handle + 1, t + 20 * 60_000)
    assertEquals(t + 20 * 60_000, reconnected.since)
    val away = HomeNow.record(reconnected, home, null, t + 25 * 60_000)
    assertFalse(away.onHome)
    assertEquals(t + 25 * 60_000, away.since)
    assertEquals("handle 0 counts as no match", false, HomeNow.record(null, home, 0L, t).onHome)
  }

  @Test fun aWakeUpRightAfterAHomeAnswerOnTheSameConnectionSkipsTheSecondFetch() {
    val c = matched()
    assertTrue(HomeNow.justConfirmed(c, t + HomeNow.SOON_SKIP_MS, up))
    assertFalse("older than 10 s: check again", HomeNow.justConfirmed(c, t + HomeNow.SOON_SKIP_MS + 1, up))
    assertFalse("the connection changed: check again", HomeNow.justConfirmed(c, t + 1, connected = { false }))
    assertFalse("a no is always checked again", HomeNow.justConfirmed(HomeNow.record(null, home, null, t), t + 1, up))
    assertFalse(HomeNow.justConfirmed(null, t, up))
    assertFalse("a clock set back", HomeNow.justConfirmed(c, t - 1, up))
  }

  @Test fun theWifiWakeUpIsArmedOnlyWithAHomeAndBothSwitchesOn() {
    // HomeSettings() defaults: no home, sharing off, the home Wi-Fi switch off (HomeRules.kt is not on the pure harness).
    assertEquals("a default install registers nothing", HomeNow.Wake.DISARM, HomeNow.wake(homeSaved = false, share = false, homeNow = false))
    assertEquals("switch on registers", HomeNow.Wake.ARM, HomeNow.wake(homeSaved = true, share = true, homeNow = true))
    assertEquals("switch off unregisters", HomeNow.Wake.DISARM, HomeNow.wake(homeSaved = true, share = true, homeNow = false))
    assertEquals("sharing off unregisters", HomeNow.Wake.DISARM, HomeNow.wake(homeSaved = true, share = false, homeNow = true))
    assertEquals("no saved home unregisters", HomeNow.Wake.DISARM, HomeNow.wake(homeSaved = false, share = true, homeNow = true))
  }
}
