package expo.modules.aihubcore.core

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class KeyHealthTest {
  private val a = "Groq key ending 1111"
  private val b = "Groq key ending 2222"

  @Test fun anUnseenKeyIsUnknown() {
    assertEquals(KeyState.UNKNOWN, KeyHealth().view(a, "groq", 0).state)
  }

  @Test fun okRefusedAndLimitedAreRecordedPerKey() {
    val h = KeyHealth()
      .record(a, KeyEvent(KeyStatus.OK), 100)
      .record(b, KeyEvent(KeyStatus.REFUSED, 401), 200)
    assertEquals(KeyView(KeyState.OK, 100), h.view(a, "groq", 300))
    assertEquals(KeyView(KeyState.REFUSED, 200, code = 401), h.view(b, "groq", 300))
  }

  @Test fun limitedCountsDownToItsEndThenPasses() {
    val h = KeyHealth().record(a, KeyEvent(KeyStatus.LIMITED, 429, 30_000), 1_000)
    assertEquals(KeyView(KeyState.LIMITED, 1_000, 31_000, 429), h.view(a, "groq", 20_000))
    assertEquals(KeyState.LIMIT_PASSED, h.view(a, "groq", 31_000).state)
    assertEquals(null, h.view(a, "groq", 40_000).untilMs)
  }

  @Test fun aLimitWithoutAnAnswerUsesTheDefaultHold() {
    val h = KeyHealth().record(a, KeyEvent(KeyStatus.LIMITED, 429), 0)
    assertEquals(Queue.DEFAULT_HOLD_MS, h.view(a, "groq", 0).untilMs)
  }

  @Test fun theServiceHoldExtendsALimitedKeyButNeverAnOkOne() {
    val h = KeyHealth()
      .record(a, KeyEvent(KeyStatus.LIMITED, 429, 5_000), 0)
      .record(b, KeyEvent(KeyStatus.OK), 0)
      .hold("groq", 50_000)
    assertEquals(50_000L, h.view(a, "groq", 10_000).untilMs)
    assertEquals(KeyState.OK, h.view(b, "groq", 10_000).state)
    // Another service's hold does not touch this key.
    assertEquals(KeyState.LIMIT_PASSED, h.view(a, "gemini", 10_000).state)
    assertEquals(60_000L, h.hold("groq", 60_000).held["groq"])
    assertEquals(60_000L, h.hold("groq", 60_000).hold("groq", 1).held["groq"])
  }

  @Test fun theNewestResultWins() {
    val h = KeyHealth().record(a, KeyEvent(KeyStatus.REFUSED, 403), 1).record(a, KeyEvent(KeyStatus.OK), 2)
    assertEquals(KeyState.OK, h.view(a, "groq", 3).state)
  }

  @Test fun keepsOnlyTheNewestFiftyKeys() {
    var h = KeyHealth()
    for (i in 1..60) h = h.record("Groq key ending $i", KeyEvent(KeyStatus.OK), i.toLong())
    assertEquals(KeyHealth.MAX_KEYS, h.keys.size)
    assertFalse("Groq key ending 1" in h.keys)
    assertTrue("Groq key ending 60" in h.keys)
  }

  @Test fun roundTripsAndReadsDamageAsEmpty() {
    val h = KeyHealth().record(a, KeyEvent(KeyStatus.LIMITED, 429, 9_000), 5).record(b, KeyEvent(KeyStatus.REFUSED, 401), 6).hold("groq", 77)
    assertEquals(h, KeyHealth.fromJson(h.toJson()))
    assertEquals(KeyHealth(), KeyHealth.fromJson(null))
    assertEquals(KeyHealth(), KeyHealth.fromJson("{oops"))
    val partly = KeyHealth.fromJson("""{"keys":{"x":{"status":"weird","atMs":1},"y":{"status":"ok","atMs":2}},"held":{"groq":"soon"}}""")
    assertEquals(setOf("y"), partly.keys.keys)
    assertEquals(emptyMap<String, Long>(), partly.held)
  }

  @Test fun onlyLabelsStatusesAndTimesAreSaved() {
    val key = "gsk_SECRETSECRET1234"
    val h = KeyHealth().record(labelOf(key), KeyEvent(KeyStatus.REFUSED, 401), 1)
    val text = h.toJson()
    assertFalse("SECRET" in text)
    val row = Json.parseToJsonElement(text).jsonObject["keys"]!!.jsonObject[labelOf(key)]!!.jsonObject
    assertEquals(setOf("status", "atMs", "code"), row.keys)
  }
}
