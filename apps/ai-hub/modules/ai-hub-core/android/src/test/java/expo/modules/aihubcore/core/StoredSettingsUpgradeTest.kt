package expo.modules.aihubcore.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

// The hub's setting files (aihub-settings/<name>.json) as earlier builds wrote them, read by today's code.
class StoredSettingsUpgradeTest {
  @Test fun usageFromBeforeDailyCountsKeepsItsLifetimeTotalsAndStartsTheDays() {
    val old = """{"apps":{"com.haroon.inflow":{"groq":{"calls":412,"inputTokens":901233,"outputTokens":51200,"lastUsedMs":1764000000000}},
      "com.haroon.pdfeditor":{"gemini":{"calls":88,"inputTokens":30000,"outputTokens":0,"lastUsedMs":1763900000000}}}}"""
    val u = Usage.fromJson(old)
    assertEquals(UsageCount(412, 901233, 51200, 1764000000000), u.apps["com.haroon.inflow"]?.get("groq"))
    assertEquals(emptyMap<String, Any>(), u.days)
    val next = u.record("com.haroon.inflow", "groq", 10, 5, 1764000100000).recordJob("com.haroon.inflow", "chat", 20424, JobCount(calls = 1, inputTokens = 10, outputTokens = 5))
    assertEquals(413L, Usage.fromJson(next.toJson()).apps["com.haroon.inflow"]?.get("groq")?.calls)
    assertEquals(88L, Usage.fromJson(next.toJson()).apps["com.haroon.pdfeditor"]?.get("gemini")?.calls)
    assertEquals(JobCount(calls = 1, inputTokens = 10, outputTokens = 5), Usage.fromJson(next.toJson()).today("com.haroon.inflow", 20424)["chat"])
  }

  @Test fun dayCountsSavedBeforeImagesTextsAndAudioWereCountedReadAsZeroForThose() {
    val old = """{"apps":{},"days":{"com.haroon.inflow":{"20420":{"chat":{"calls":3,"inputTokens":300,"outputTokens":30}}}}}"""
    assertEquals(JobCount(3, 300, 30, 0, 0, 0), Usage.fromJson(old).today("com.haroon.inflow", 20420)["chat"])
  }

  @Test fun modelChoicesSavedEarlierKeepTheirServiceAndModelAndFillTheRestWithDefaults() {
    val m = Settings.models("""{"chat":{"service":"gemini","model":"gemini-3.5-flash-lite"}}""")
    assertEquals(ModelChoice(Service.GEMINI, "gemini-3.5-flash-lite"), m[Job.CHAT])
    assertEquals(Job.VISION.default, m[Job.VISION])
    assertEquals(Job.EMBED.default, m[Job.EMBED])
    assertEquals(Job.TRANSCRIBE.default, m[Job.TRANSCRIBE])
    // Upper-case job names (an older screen) still count; a job on a service it cannot run on falls back to its default.
    val n = Settings.models("""{"CHAT":{"service":"GROQ","model":"openai/gpt-oss-20b"},"embed":{"service":"groq","model":"x"}}""")
    assertEquals(ModelChoice(Service.GROQ, "openai/gpt-oss-20b"), n[Job.CHAT])
    assertEquals(Job.EMBED.default, n[Job.EMBED])
  }

  @Test fun appSwitchesKeepTheOwnersChoicesAndUnknownAppsStayOff() {
    val s = Settings.switches("""{"com.haroon.inflow":true,"com.haroon.pdfeditor":false,"com.haroon.designeditor":"yes"}""")
    assertEquals(mapOf("com.haroon.inflow" to true, "com.haroon.pdfeditor" to false), s)
    assertNull(s["com.haroon.deputy"])
  }

  @Test fun keyHealthFromBeforeServiceHoldsAndCallLogFromBeforeErrorFieldsReadBack() {
    val h = KeyHealth.fromJson("""{"keys":{"Groq key ending 1a2b":{"status":"limited","atMs":100,"untilMs":5000}}}""")
    assertEquals(KeyResult(KeyStatus.LIMITED, 100, 5000, null), h.keys["Groq key ending 1a2b"])
    assertEquals(emptyMap<String, Long>(), h.held)
    val log = CallLog.parse("""{"calls":[{"pkg":"com.haroon.inflow","job":"chat","service":"groq","timeMs":1764000000000}]}""")
    assertEquals(listOf(LoggedCall("com.haroon.inflow", "chat", "groq", 1764000000000)), log)
    assertEquals(log, CallLog.parse(CallLog.toJson(log)))
  }
}
