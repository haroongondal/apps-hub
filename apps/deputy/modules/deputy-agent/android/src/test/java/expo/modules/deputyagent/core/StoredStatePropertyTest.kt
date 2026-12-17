package expo.modules.deputyagent.core

import java.io.File
import java.time.DayOfWeek
import kotlin.random.Random
import kotlinx.serialization.json.JsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

/**
 * Deputy's stored state in random shapes earlier, later or broken writers left: the `settings` JSON in deputy-settings, the
 * `schedules` list beside it, each schedule's JSONL history and the Export my tasks file. Invariants: every part that still reads
 * is kept exactly and nothing is duplicated; a repeating task stored off never reads as on (an unreadable switch drops the task);
 * a cost limit that falls back never rises above what the owner stored; an imported repeating task is always off; and writing
 * back what was read, then reading again, gives the same state.
 */
class StoredStatePropertyTest {
  @get:Rule val tmp = TemporaryFolder()

  private val names = listOf("Alarm", "Morning check", "Bill reminder", "میرا کام", "Say \"hi\"", "a\\b", "x".repeat(60), "🔔 Bell")
  private val tasks = listOf("Read my next alarm.", "Open the weather app and tell me today's high.", "Line one\nline two", "Text Ali: \"on my way\"")
  private fun Random.days() = DayOfWeek.entries.filter { nextBoolean() }.toSet().ifEmpty { setOf(DayOfWeek.of(1 + nextInt(7))) }
  private fun q(s: String) = JsonPrimitive(s).toString()
  private fun days(d: Set<DayOfWeek>) = d.sorted().joinToString(",", "[", "]") { "${it.value}" }

  // ---- settings ----------------------------------------------------------------------------------------------------------------

  private data class Part(val json: List<Pair<String, String>>, val valid: Boolean, val baseUrl: String, val model: String, val prices: Prices?)

  private fun modelPart(r: Random): Part = when (r.nextInt(7)) {
    0 -> Part(listOf("baseUrl" to q(Settings.GEMINI_URL), "model" to q(Settings.GEMINI_MODEL), "customPrices" to "false"), true, Settings.GEMINI_URL, Settings.GEMINI_MODEL, null)
    1 -> Part(listOf("baseUrl" to q(Settings.GROQ_URL), "model" to q("openai/gpt-oss-20b"), "customPrices" to "false"), true, Settings.GROQ_URL, "openai/gpt-oss-20b", null)
    2 -> {
      val p = Prices(listOf(0.001, 0.5, 1000.0)[r.nextInt(3)], listOf(0.0, 0.05)[r.nextInt(2)], listOf(0.001, 2.5)[r.nextInt(2)])
      Part(listOf("baseUrl" to q("https://llm.example.com/v1/"), "model" to q("my-model"), "customPrices" to "true",
        "inputPerM" to "${p.inputPerM}", "cachedPerM" to "${p.cachedPerM}", "outputPerM" to "${p.outputPerM}"), true, "https://llm.example.com/v1/", "my-model", p)
    }
    3 -> Part(listOf("baseUrl" to q("http://llm.example.com/"), "model" to q("my-model"), "customPrices" to "true", "inputPerM" to "1", "cachedPerM" to "0", "outputPerM" to "1"), false, "", "", null)
    4 -> Part(listOf("baseUrl" to q("https://llm.example.com/v1/"), "model" to q("my-model"), "customPrices" to "false"), false, "", "", null)
    5 -> Part(listOf("baseUrl" to q(Settings.GEMINI_URL), "model" to q(listOf("", "two words", "x".repeat(101))[r.nextInt(3)])), false, "", "", null)
    else -> Part(listOf("baseUrl" to q("https://llm.example.com/v1/"), "model" to q("m"), "customPrices" to "true", "inputPerM" to "0", "cachedPerM" to "0", "outputPerM" to "1"), false, "", "", null)
  }

  private val stepValues = listOf("1", "30", "100", "0", "101", "2.5", "\"30\"", "null", "-4")
  private val minuteValues = listOf("1", "10", "60", "0", "61", "1.5", "\"10\"", "true")
  private val costValues = listOf("0.01", "0.5", "1.0", "20", "0.001", "25", "0", "-1", "\"1\"", "1000")
  private val dailyValues = listOf("0.01", "3", "5.0", "100", "150", "0", "\"5\"", "1e9")

  @Test fun settingsKeepEveryPartThatReadsAndALimitThatFallsBackNeverRisesAboveTheStoredOne() {
    val r = Random(22)
    val d = Caps()
    repeat(4000) { k ->
      val part = modelPart(r)
      val fields = part.json.toMutableList()
      val caps = mutableMapOf<String, String>()
      for ((key, values) in listOf("maxSteps" to stepValues, "maxMinutes" to minuteValues, "maxCostUsd" to costValues, "dailyCostUsd" to dailyValues)) {
        if (r.nextInt(8) != 0) caps[key] = values[r.nextInt(values.size)]
      }
      fields += caps.toList()
      // Written by this build (knownModel), an older one (none) or a later one (an extra key).
      if (r.nextBoolean()) fields += "knownModel" to q("Gemini 3.5 Flash-Lite")
      if (r.nextInt(4) == 0) fields += "laterSwitch" to "true"
      val text = fields.shuffled(r).joinToString(",", "{", "}") { (a, b) -> "\"$a\":$b" }
      val s = Settings.fromJson(text)

      if (part.valid) {
        assertEquals("#$k $text", Triple(part.baseUrl, part.model, part.prices), Triple(s.baseUrl, s.model, s.prices))
      } else {
        assertEquals("#$k $text", Triple(Settings.GEMINI_URL, Settings.GEMINI_MODEL, null), Triple(s.baseUrl, s.model, s.prices))
      }
      fun num(key: String) = caps[key]?.toDoubleOrNull()?.takeIf { !caps[key]!!.startsWith("\"") }
      fun whole(key: String, max: Double, default: Long) = num(key)?.takeIf { it in 1.0..max && it % 1 == 0.0 }?.toLong() ?: default
      fun cost(key: String, max: Double, default: Double): Double {
        val v = num(key) ?: return default
        return if (v in 0.01..max) v else minOf(default, maxOf(v, 0.01))
      }
      assertEquals("#$k steps $text", whole("maxSteps", 100.0, d.maxSteps.toLong()).toInt(), s.caps.maxSteps)
      assertEquals("#$k minutes $text", whole("maxMinutes", 60.0, d.maxMillis / 60_000) * 60_000, s.caps.maxMillis)
      assertEquals("#$k cost $text", cost("maxCostUsd", 20.0, d.maxCostUsd), s.caps.maxCostUsd, 0.0)
      assertEquals("#$k daily $text", cost("dailyCostUsd", 100.0, d.dailyCostUsd), s.caps.dailyCostUsd, 0.0)
      num("maxCostUsd")?.let { assertTrue("#$k a cost limit rose", s.caps.maxCostUsd <= maxOf(it, 0.01) || s.caps.maxCostUsd == it) }
      num("dailyCostUsd")?.let { assertTrue("#$k a daily limit rose", s.caps.dailyCostUsd <= maxOf(it, 0.01) || s.caps.dailyCostUsd == it) }

      // Saved again (OwnerStore writes toJson) and read: the same settings.
      assertEquals("#$k written back", s, Settings.fromJson(s.toJson(1_795_420_800_000L)))
    }
  }

  // ---- schedules ---------------------------------------------------------------------------------------------------------------

  private fun scheduleJson(s: Schedule, fields: List<Pair<String, String>> = listOf(
    "id" to q(s.id), "name" to q(s.name), "task" to q(s.task), "hour" to "${s.hour}", "minute" to "${s.minute}",
    "days" to days(s.days), "enabled" to "${s.enabled}", "createdAt" to "${s.createdAt}",
  )) = fields.joinToString(",", "{", "}") { (a, b) -> "\"$a\":$b" }

  private fun randomSchedule(r: Random, i: Int) = Schedule(
    "s${i}x${r.nextInt(1000)}", names[r.nextInt(names.size)], tasks[r.nextInt(tasks.size)], r.nextInt(24), r.nextInt(60), r.days(), r.nextBoolean(),
    1_764_000_000_000L + r.nextLong(1_000_000_000L),
  )

  @Test fun schedulesKeepEveryTaskThatReadsAndATaskStoredOffNeverReadsAsOn() {
    val r = Random(23)
    repeat(2500) { k ->
      val expected = mutableListOf<Schedule>()
      val offIds = mutableSetOf<String>()
      val entries = (0 until r.nextInt(8)).map { i ->
        val s = randomSchedule(r, i)
        if (!s.enabled) offIds += s.id
        val base = listOf(
          "id" to q(s.id), "name" to q(s.name), "task" to q(s.task), "hour" to "${s.hour}", "minute" to "${s.minute}",
          "days" to days(s.days), "enabled" to "${s.enabled}", "createdAt" to "${s.createdAt}",
        )
        when (r.nextInt(12)) {
          // Kept: a later build's extra key, keys in another order, a day listed twice, the switch written as a string.
          0 -> { expected += s; scheduleJson(s, base + ("lastRunAt" to "5")) }
          1 -> { expected += s; scheduleJson(s, base.shuffled(r)) }
          2 -> { expected += s; scheduleJson(s, base.map { if (it.first == "days") "days" to days(s.days).replace("[", "[${s.days.first().value},") else it }) }
          3 -> { expected += s; scheduleJson(s, base.map { if (it.first == "enabled") "enabled" to q("${s.enabled}") else it }) }
          // Dropped: a field missing, a time or day that cannot be, a name too long, a switch that does not read.
          4 -> scheduleJson(s, base.filterIndexed { j, _ -> j != r.nextInt(base.size) }.let { if (it.size == base.size) it.drop(1) else it })
          5 -> scheduleJson(s, base.map { if (it.first == "hour") "hour" to "24" else it })
          6 -> scheduleJson(s, base.map { if (it.first == "days") "days" to listOf("[]", "[8]", "[0]", "[\"mon\"]")[r.nextInt(4)] else it })
          7 -> scheduleJson(s, base.map { if (it.first == "name") "name" to q("y".repeat(61)) else it })
          8 -> scheduleJson(s, base.map { if (it.first == "enabled") "enabled" to listOf("1", "0", "\"yes\"", "null")[r.nextInt(4)] else it })
          else -> { expected += s; scheduleJson(s) }
        }
      }
      val text = entries.joinToString(",", "[", "]")
      val read = Schedule.fromJson(text)
      assertEquals("#$k $text", expected, read)
      assertEquals("#$k a task twice", read.size, read.map { it.id }.toSet().size)
      for (s in read) if (s.id in offIds) {
        assertFalse("#$k ${s.id} was off and reads on", s.enabled)
        assertNull("#$k ${s.id} is off and has a next run", s.nextRun(java.time.Instant.ofEpochMilli(s.createdAt), java.time.ZoneOffset.UTC))
      }
      // Schedules.write stores Schedule.toJson of what it read plus the change: read again, the same list.
      assertEquals("#$k written back", read, Schedule.fromJson(Schedule.toJson(read)))
    }
    assertEquals(emptyList<Schedule>(), Schedule.fromJson("{\"id\":\"s1\"}"))
    assertEquals(emptyList<Schedule>(), Schedule.fromJson("not json"))
  }

  // ---- schedule history --------------------------------------------------------------------------------------------------------

  @Test fun scheduleHistoryKeepsEveryLineThatReadsAndAKilledWriteNeverLosesIt() {
    val r = Random(24)
    val day = 86_400_000L
    var expiredSeen = 0
    repeat(400) { k ->
      val root = File(tmp.root, "h$k")
      val now = 1_795_420_800_000L
      val clock = longArrayOf(now)
      val log = ScheduleLog(root, { clock[0] })
      val dir = File(root, "schedules").apply { mkdirs() }
      val kept = mutableListOf<ScheduleRun>()
      var expired = 0
      val lines = (0 until r.nextInt(30)).map { i ->
        val at = now - (29 - i) * day / 2 + r.nextLong(1000) - if (r.nextInt(6) == 0) 40 * day else 0
        val outcome = Outcome.entries[r.nextInt(Outcome.entries.size)]
        val run = ScheduleRun(at, outcome, listOf("", "Your next alarm is 07:30.", "Said \"done\"")[r.nextInt(3)],
          // started() always names the run; only a skipped or finished line can lack one.
          if (outcome == Outcome.RUNNING || r.nextBoolean()) "r$i" else null)
        fun good(line: String): String {
          if (at < now - ScheduleLog.KEEP_MS) expired++ else kept += run
          return line
        }
        val runId = run.runId?.let(::q) ?: "null"
        when (r.nextInt(8).let { if (it == 0 && outcome == Outcome.RUNNING) 7 else it }) {
          // An older line without runId, an outcome in capitals and a later build's extra key all read.
          0 -> good("{\"at\":$at,\"outcome\":\"${outcome.name.lowercase()}\",\"summary\":${q(run.summary)}}")
          1 -> good("{\"at\":$at,\"outcome\":\"${outcome.name}\",\"summary\":${q(run.summary)},\"runId\":$runId}")
          2 -> good("{\"summary\":${q(run.summary)},\"runId\":$runId,\"steps\":4,\"outcome\":\"${outcome.name.lowercase()}\",\"at\":$at}")
          // Unreadable lines are skipped: cut off mid-write, an outcome this build does not know, no summary.
          3 -> "{\"at\":$at,\"outcome\":\"fin"
          4 -> "{\"at\":$at,\"outcome\":\"paused\",\"summary\":\"\",\"runId\":null}"
          5 -> "{\"at\":$at,\"outcome\":\"finished\",\"runId\":null}"
          else -> good("{\"at\":$at,\"outcome\":\"${outcome.name.lowercase()}\",\"summary\":${q(run.summary)},\"runId\":$runId}")
        }
      }
      val want = kept
      File(dir, "abc1.jsonl").writeText(lines.joinToString("") { "$it\n" })
      // A write killed before its rename leaves a .tmp beside the file; reading ignores it.
      if (r.nextBoolean()) File(dir, "abc1.jsonl.tmp").writeText("{\"at\":1,\"outc")
      val first = log.list("abc1", null, false)
      val readBack = first.asReversed()
      assertEquals("#$k lines", want.size, readBack.size)
      for ((w, g) in want.zip(readBack)) {
        assertEquals("#$k at", w.at, g.at)
        assertEquals("#$k outcome", if (w.outcome == Outcome.RUNNING) Outcome.FAILED else w.outcome, g.outcome)
        assertEquals("#$k summary", if (w.outcome == Outcome.RUNNING) ScheduleLog.CUT_OFF else w.summary, g.summary)
      }
      // Reading twice gives the same; expired lines were removed from the file, nothing else.
      assertEquals("#$k second read", first, log.list("abc1", null, false))
      // A new run lands on top of every kept line, up to the cap of 30.
      log.started("abc1", "new")
      val after = log.list("abc1", "new", false)
      assertEquals("#$k after a start", (first.asReversed() + ScheduleRun(now, Outcome.RUNNING, "", "new")).takeLast(ScheduleLog.MAX), after.asReversed())
      expiredSeen += expired
    }
    assertTrue("expired lines were generated", expiredSeen > 100)
  }

  // ---- Export my tasks ---------------------------------------------------------------------------------------------------------

  @Test fun anExportedFileImportsTheSameTasksAndEveryImportedRepeatingTaskIsOff() {
    val r = Random(25)
    repeat(2000) { k ->
      val saved = (0 until r.nextInt(5)).map { i ->
        SavedTask("t$i", names[r.nextInt(names.size)], tasks[r.nextInt(tasks.size)] + " ($i)", listOf("com.whatsapp", "com.android.chrome", "pk.easypaisa").filter { r.nextBoolean() })
      }
      val repeating = (0 until r.nextInt(5)).map { i ->
        TaskExport.ScheduleEntry(names[r.nextInt(names.size)], tasks[r.nextInt(tasks.size)] + " [$i]", r.nextInt(24), r.nextInt(60), r.days(), r.nextBoolean())
      }
      var text = TaskExport.export(saved, repeating)
      // A file from before repeating tasks had no "schedules"; a later Deputy may add keys.
      val dropSchedules = repeating.isEmpty() && r.nextBoolean()
      if (dropSchedules) text = text.replace(",\"schedules\":[]", "")
      if (r.nextInt(3) == 0) text = text.dropLast(1) + ",\"exportedAt\":1}"
      if (r.nextInt(4) == 0) text = "﻿" + text
      if (saved.isEmpty() && repeating.isEmpty()) {
        try { TaskExport.parse(text.toByteArray()); fail("#$k an empty file imported") } catch (_: TaskExport.Refused) {}
        return@repeat
      }
      val b = TaskExport.parse(text.toByteArray())
      assertEquals("#$k tasks", saved.map { Triple(it.name, it.task, it.apps) }, b.tasks.map { Triple(it.name, it.task, it.apps) })
      assertEquals("#$k repeating", repeating, b.schedules)
      val plan = TaskExport.plan(b, emptyList(), emptyList())
      assertTrue("#$k an imported repeating task is on", plan.schedules.none { it.enabled })
      assertEquals("#$k imported", repeating.map { it.copy(enabled = false) }, plan.schedules)
      // Importing the same file again adds nothing.
      val again = TaskExport.plan(b, plan.tasks, plan.schedules.map { it.task })
      assertTrue("#$k imported twice", again.isEmpty)
      // A newer file is refused, never half read.
      val newer = text.replace("\"version\":1", "\"version\":2")
      try { TaskExport.parse(newer.toByteArray()); fail("#$k a newer file imported") } catch (_: TaskExport.Refused) {}
    }
  }
}
