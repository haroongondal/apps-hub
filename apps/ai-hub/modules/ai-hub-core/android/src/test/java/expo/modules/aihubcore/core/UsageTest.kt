package expo.modules.aihubcore.core

import org.junit.Assert.assertEquals
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import org.junit.Test

class UsageTest {
  private val usage = Usage()
    .record("com.haroon.nexus", "groq", 10, 5, 100)
    .record("com.haroon.nexus", "groq", 1, 2, 200)
    .record("com.haroon.nexus", "gemini", 7, 0, 300)

  @Test fun recordAddsPerAppAndService() {
    assertEquals(UsageCount(2, 11, 7, 200), usage.apps["com.haroon.nexus"]!!["groq"])
    assertEquals(UsageCount(1, 7, 0, 300), usage.apps["com.haroon.nexus"]!!["gemini"])
  }

  @Test fun recordLeavesOriginalUnchanged() {
    val base = Usage()
    base.record("a", "groq", 1, 1, 1)
    assertEquals(emptyMap<String, Map<String, UsageCount>>(), base.apps)
  }

  @Test fun aRemovedAppLosesItsTotalsAndItsDaysAndNoOtherAppDoes() {
    val both = usage.recordJob("com.haroon.nexus", "chat", 100, JobCount(1)).record("com.haroon.testapp", "groq", 3, 4, 400).recordJob("com.haroon.testapp", "chat", 100, JobCount(1))
    val left = both.without("com.haroon.testapp")
    assertEquals(usage.recordJob("com.haroon.nexus", "chat", 100, JobCount(1)), left)
    assertEquals("an app it has never heard of", left, left.without("com.haroon.other"))
  }

  @Test fun roundTrip() {
    assertEquals(usage, Usage.fromJson(usage.toJson()))
  }

  @Test fun unknownFieldsIgnored() {
    val json = """{"v":2,"apps":{"a":{"groq":{"calls":3,"inputTokens":1,"outputTokens":2,"lastUsedMs":9,"extra":"x"}}},"other":1}"""
    assertEquals(UsageCount(3, 1, 2, 9), Usage.fromJson(json).apps["a"]!!["groq"])
  }

  @Test fun corruptOrMissingGivesEmpty() {
    assertEquals(Usage(), Usage.fromJson("{not json"))
    assertEquals(Usage(), Usage.fromJson(""))
    assertEquals(Usage(), Usage.fromJson(null))
    assertEquals(Usage(), Usage.fromJson("""{"apps":{"a":5}}"""))
  }

  @Test fun onlyCountsAreSerialised() {
    val root = Json.parseToJsonElement(usage.toJson()).jsonObject
    assertEquals(setOf("apps", "days"), root.keys)
    val services = root["apps"]!!.jsonObject.values.flatMap { it.jsonObject.values }
    assertEquals(2, services.size)
    services.forEach { assertEquals(setOf("calls", "inputTokens", "outputTokens", "lastUsedMs"), it.jsonObject.keys) }
  }

  @Test fun dayBucketsSplitByAppAndJobAndSum() {
    val u = Usage()
      .recordJob("a", "chat", 100, JobCount(1, 10, 5))
      .recordJob("a", "chat", 100, JobCount(1, 1, 1))
      .recordJob("a", "vision", 100, JobCount(1, 3, 2, images = 1))
      .recordJob("a", "embed", 99, JobCount(1, texts = 40))
      .recordJob("a", "transcribe", 98, JobCount(1, audioSeconds = 61))
      .recordJob("b", "chat", 100, JobCount(1, 7, 7))
    assertEquals(JobCount(2, 11, 6), u.today("a", 100)["chat"])
    assertEquals(setOf("chat", "vision"), u.today("a", 100).keys)
    assertEquals(1L, u.today("a", 100)["vision"]!!.images)
    assertEquals(setOf("chat", "vision", "embed", "transcribe"), u.last30("a", 100).keys)
    assertEquals(40L, u.last30("a", 100)["embed"]!!.texts)
    assertEquals(61L, u.last30("a", 100)["transcribe"]!!.audioSeconds)
    assertEquals(JobCount(1, 7, 7), u.last30("b", 100)["chat"])
    assertEquals(emptyMap<String, JobCount>(), u.today("nobody", 100))
  }

  @Test fun daysOlderThanThirtyAreDropped() {
    val u = Usage().recordJob("a", "chat", 70, JobCount(1)).recordJob("a", "chat", 71, JobCount(1)).recordJob("a", "chat", 100, JobCount(1))
    // Day 100 keeps 71..100; day 70 is gone, day 71 stays.
    assertEquals(setOf(71L, 100L), u.days["a"]!!.keys)
    assertEquals(2L, u.last30("a", 100)["chat"]!!.calls)
    assertEquals(1L, u.last30("a", 71)["chat"]!!.calls)
    // An app with nothing left in the window disappears.
    val gone = Usage().recordJob("old", "chat", 10, JobCount(1)).recordJob("a", "chat", 100, JobCount(1))
    assertEquals(setOf("a"), gone.days.keys)
  }

  @Test fun recordJobLeavesLifetimeTotalsAlone() {
    val u = usage.recordJob("com.haroon.nexus", "chat", 5, JobCount(1, 1, 1))
    assertEquals(usage.apps, u.apps)
  }

  @Test fun dayBucketsRoundTripAndOldFilesStillRead() {
    val u = usage.recordJob("a", "embed", 20000, JobCount(1, texts = 3, images = 2, audioSeconds = 9))
    assertEquals(u, Usage.fromJson(u.toJson()))
    val old = Usage.fromJson("""{"apps":{"a":{"groq":{"calls":3,"inputTokens":1,"outputTokens":2,"lastUsedMs":9}}}}""")
    assertEquals(emptyMap<String, Map<Long, Map<String, JobCount>>>(), old.days)
    assertEquals(3L, old.apps["a"]!!["groq"]!!.calls)
    val damaged = Usage.fromJson("""{"apps":{"a":{"groq":{"calls":3}}},"days":{"a":{"notaday":{}}}}""")
    assertEquals(3L, damaged.apps["a"]!!["groq"]!!.calls)
    assertEquals(emptyMap<String, Map<Long, Map<String, JobCount>>>(), damaged.days)
  }

  @Test fun dayBucketsHoldCountsOnly() {
    val u = Usage().recordJob("a", "vision", 5, JobCount(1, 2, 3, 1, 0, 0))
    val job = Json.parseToJsonElement(u.toJson()).jsonObject["days"]!!.jsonObject["a"]!!.jsonObject["5"]!!.jsonObject["vision"]!!.jsonObject
    assertEquals(setOf("calls", "inputTokens", "outputTokens", "images", "texts", "audioSeconds"), job.keys)
  }

  @Test fun dayNumberFollowsTheLocalClock() {
    val dayMs = 86_400_000L
    assertEquals(0L, UsageDays.dayOf(0, 0))
    // 23:30 UTC is already tomorrow at +05:00, and still the day before at -05:00 just after midnight UTC.
    assertEquals(1L, UsageDays.dayOf(dayMs - 30 * 60_000L, 5 * 3_600_000L))
    assertEquals(-1L, UsageDays.dayOf(30 * 60_000L, -5 * 3_600_000L))
  }
}
