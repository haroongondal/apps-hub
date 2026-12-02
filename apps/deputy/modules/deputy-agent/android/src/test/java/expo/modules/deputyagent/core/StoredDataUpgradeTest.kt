package expo.modules.deputyagent.core

import java.io.File
import java.time.DayOfWeek
import java.time.ZoneOffset
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

// What earlier Deputy builds left on the phone, read by today's code: the run log from before repeating tasks (no trigger,
// no timings), the owner's settings, saved and repeating tasks, the schedule history and a tasks file from Export my tasks.
class StoredDataUpgradeTest {
  @get:Rule val tmp = TemporaryFolder()
  private val clock = 1_793_268_900_000L // 2026-10-29T10:15:00Z

  private fun oldRun(name: String, vararg lines: String) {
    File(tmp.root, "runs").mkdirs()
    File(tmp.root, "runs/$name").writeText(lines.joinToString("") { "$it\n" })
  }

  @Test fun aRunLoggedBeforeRepeatingTasksAndTimingsIsListedReadCountedAndRecalled() {
    oldRun(
      "20261029-090000-r-old.jsonl",
      """{"type":"start","runId":"r-old","task":"Send Ammi 'on my way' on WhatsApp","model":"gemini-3.8-flash","at":1793264400000}""",
      """{"type":"step","n":1,"app":"WhatsApp","action":"open WhatsApp","verdict":"allow","result":"ok","costUsd":0.01}""",
      """{"type":"step","n":2,"app":"WhatsApp","action":"tap Send","verdict":"confirm","result":"ok","costUsd":0.02}""",
      """{"type":"end","status":"done","summary":"Sent.","costUsd":0.03}""",
    )
    val store = RunStore(tmp.root, { clock }, ZoneOffset.UTC)
    val run = store.list(10).single()
    assertEquals(RunSummary("r-old", "Send Ammi 'on my way' on WhatsApp", 1793264400000, "done", "Sent.", 0.03, 2, null, null), run)
    val steps = store.read("r-old").filterIsInstance<RunEvent.Step>()
    assertEquals(listOf(0L, 0L), steps.map { it.modelMs })
    assertEquals(0.03, store.spentToday(), 1e-9)
    assertNotNull(store.recall("Send Ammi 'running late' on WhatsApp"))
  }

  @Test fun storedSettingsForEachKnownModelAndForCustomPricesComeBackUnchanged() {
    val caps = Caps(maxSteps = 45, maxCostUsd = 0.5, maxMillis = 20 * 60_000L, dailyCostUsd = 2.0)
    val saved = Settings.KNOWN.map { Settings(it.baseUrl, it.model, null, caps) } +
      Settings(Settings.GEMINI_URL, "gemini-3.8-flash", Prices(0.75, 0.075, 3.75), caps)
    for (s in saved) assertEquals(s, Settings.fromJson(s.toJson(clock)))
    // The JSON exactly as the 1.x settings screen stored it for the default model.
    val stored = """{"baseUrl":"https://generativelanguage.googleapis.com/v1beta/openai/","model":"gemini-3.5-flash-lite","knownModel":"Gemini 3.5 Flash-Lite",
      "customPrices":false,"inputPerM":0.3,"cachedPerM":0.03,"outputPerM":2.5,"maxSteps":45,"maxCostUsd":0.5,"maxMinutes":20,"dailyCostUsd":2.0}"""
    assertEquals(Settings(caps = caps), Settings.fromJson(stored))
  }

  private fun stored(vararg changes: Pair<String, Any?>): String {
    val m = linkedMapOf<String, Any?>(
      "baseUrl" to Settings.GEMINI_URL, "model" to Settings.GEMINI_MODEL, "customPrices" to false,
      "maxSteps" to 45, "maxCostUsd" to 0.5, "maxMinutes" to 20, "dailyCostUsd" to 2.0,
    )
    m.putAll(changes)
    return m.entries.joinToString(",", "{", "}") { (k, v) -> "\"$k\":" + if (v is String) "\"$v\"" else v.toString() }
  }

  @Test fun aModelThatNoLongerValidatesResetsOnlyTheModelAndKeepsTheOwnersLimits() {
    val s = Settings.fromJson(stored("model" to "gemini-2.0-flash"))
    assertEquals(Settings.GEMINI_MODEL, s.model)
    assertEquals(Caps(45, 0.5, 20 * 60_000L, 2.0), s.caps)
    // An address that is no longer allowed goes the same way.
    assertEquals(Caps(45, 0.5, 20 * 60_000L, 2.0), Settings.fromJson(stored("baseUrl" to "http://example.com/")).caps)
  }

  @Test fun eachLimitThatNoLongerValidatesResetsAloneAndTheRestStay() {
    val steps = Settings.fromJson(stored("maxSteps" to 500))
    assertEquals(Caps(Caps().maxSteps, 0.5, 20 * 60_000L, 2.0), steps.caps)
    val minutes = Settings.fromJson(stored("maxMinutes" to 7.5))
    assertEquals(Caps(45, 0.5, Caps().maxMillis, 2.0), minutes.caps)
    val model = Settings.fromJson(stored("model" to "openai/gpt-oss-20b", "baseUrl" to Settings.GROQ_URL, "maxSteps" to "lots"))
    assertEquals("openai/gpt-oss-20b", model.model)
    assertEquals(Caps().maxSteps, model.caps.maxSteps)
  }

  @Test fun aCostLimitThatFallsBackNeverRisesAboveWhatTheOwnerStored() {
    // Above the allowed range: the default, which is lower.
    assertEquals(Caps().maxCostUsd, Settings.fromJson(stored("maxCostUsd" to 50.0)).caps.maxCostUsd, 0.0)
    assertEquals(Caps().dailyCostUsd, Settings.fromJson(stored("dailyCostUsd" to 500.0)).caps.dailyCostUsd, 0.0)
    // Below the range: the smallest limit allowed, never the higher default.
    assertEquals(0.01, Settings.fromJson(stored("maxCostUsd" to 0.001)).caps.maxCostUsd, 0.0)
    assertEquals(0.01, Settings.fromJson(stored("dailyCostUsd" to -3.0)).caps.dailyCostUsd, 0.0)
    // Not a number at all: the default.
    assertEquals(Caps().dailyCostUsd, Settings.fromJson(stored("dailyCostUsd" to "five")).caps.dailyCostUsd, 0.0)
    assertEquals(0.5, Settings.fromJson(stored("dailyCostUsd" to "five")).caps.maxCostUsd, 0.0)
  }

  @Test fun aKeySavedBeforeSettingsHadAnAddressStillBelongsToTheGeminiSetting() {
    assertEquals(true, Settings().ownsKeySavedFor(null))
    assertEquals(false, Settings(Settings.GROQ_URL, "openai/gpt-oss-120b").ownsKeySavedFor(null))
  }

  @Test fun savedAndRepeatingTasksStoredByEarlierBuildsReadBack() {
    val tasks = SavedTask.fromJson("""[{"id":"t1","name":"امی کو پیغام","task":"Send Ammi 'کھانا کھا لیا؟' on WhatsApp","apps":["com.whatsapp"]},
      {"id":"t2","name":"Bill","task":"Pay the K-Electric bill","apps":[]}]""")
    assertEquals(listOf("t1", "t2"), tasks.map { it.id })
    assertEquals(listOf("com.whatsapp"), tasks[0].apps)
    val schedules = Schedule.fromJson("""[{"id":"s1","name":"Morning","task":"Read my bank SMS","hour":7,"minute":30,"days":[1,2,3,4,5],
      "enabled":true,"createdAt":1793000000000}]""")
    assertEquals(setOf(DayOfWeek.MONDAY, DayOfWeek.TUESDAY, DayOfWeek.WEDNESDAY, DayOfWeek.THURSDAY, DayOfWeek.FRIDAY), schedules.single().days)
    assertEquals(schedules, Schedule.fromJson(Schedule.toJson(schedules)))
  }

  @Test fun theScheduleHistoryFromAnEarlierBuildReadsAndACutOffRunShowsAsFailed() {
    File(tmp.root, "schedules").mkdirs()
    File(tmp.root, "schedules/s1.jsonl").writeText(
      """{"at":1793000000000,"outcome":"finished","summary":"Done.","runId":"r1"}""" + "\n" +
        """{"at":1793086400000,"outcome":"skipped","summary":"The phone was locked.","runId":null}""" + "\n" +
        """{"at":1793172800000,"outcome":"running","summary":"","runId":"r3"}""" + "\n",
    )
    val list = ScheduleLog(tmp.root) { clock }.list("s1", liveRunId = null, gatePending = false)
    assertEquals(listOf(Outcome.FAILED, Outcome.SKIPPED, Outcome.FINISHED), list.map { it.outcome })
    assertNull(list[1].runId)
  }

  @Test fun aVersion1TasksFileStillImportsWithItsRepeatingTasksSwitchedOff() {
    val file = """{"format":"deputy-tasks","version":1,"tasks":[{"name":"Bill","task":"Pay the K-Electric bill","apps":["com.meezan.mobile"]}],
      "schedules":[{"name":"Morning","task":"Read my bank SMS","hour":7,"minute":30,"days":[1,3,5],"enabled":true}]}"""
    val plan = TaskExport.plan(TaskExport.parse(file.toByteArray()), emptyList(), emptyList())
    assertEquals(listOf("Pay the K-Electric bill"), plan.tasks.map { it.task })
    assertEquals(listOf(false), plan.schedules.map { it.enabled })
  }
}
