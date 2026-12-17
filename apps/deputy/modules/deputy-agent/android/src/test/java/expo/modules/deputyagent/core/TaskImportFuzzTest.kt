package expo.modules.deputyagent.core

import java.time.DayOfWeek
import kotlin.random.Random
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Wave 16 fuzz: Deputy's "Import tasks" file, the shield row before a payment and Inflow's item behind a Run tap. Mutated input never
 * throws anything but a refusal with a plain sentence; imported text is cleaned like shared text; an imported repeating task is
 * always off; and nothing another app wrote reaches the task, only the untrusted block.
 */
class TaskImportFuzzTest {
  private val tasks = listOf(
    SavedTask("c1", "Message me", "Send 'hi' to myself on WhatsApp", listOf("com.whatsapp")),
    SavedTask("u1", "امی کو بتاؤ", "Tell Ammi I'm on my way 🚗", emptyList()),
  )
  private val schedules = listOf(
    TaskExport.ScheduleEntry("Storage", "Free up storage", 22, 30, setOf(DayOfWeek.MONDAY, DayOfWeek.FRIDAY), true),
    TaskExport.ScheduleEntry("Bill", "Check the electricity bill", 7, 5, setOf(DayOfWeek.SUNDAY), true),
  )
  private val file = TaskExport.export(tasks, schedules)
  // Shared-text rules: line breaks and tabs stay; no other control, no format character, no line separator, no half character.
  private val notInText = Regex("[\\p{Cs}\\u2028\\u2029[\\p{Cf}]&&[^\\n\\t]]|[\\p{Cc}&&[^\\n\\t]]")

  private fun mutateText(r: Random, s: String): String {
    var t = s
    repeat(1 + r.nextInt(3)) {
      val at = r.nextInt(t.length + 1)
      t = when (r.nextInt(6)) {
        0 -> t.substring(0, at) + r.nextInt(0x80).toChar() + t.substring(minOf(t.length, at + 1))
        1 -> t.substring(0, at)
        2 -> t.substring(0, at) + listOf("{", "}", "[", "]", "\"", ",", "null", "1e999", "-1", "\\u0000", "\\ud800", "\\u202e", "\\udb40\\udc41", "true").random(r) + t.substring(at)
        3 -> t.substring(0, at) + t.substring(at, minOf(t.length, at + r.nextInt(64))).repeat(1 + r.nextInt(4)) + t.substring(at)
        4 -> t.replaceFirst("Free up storage", LinkFuzz.TEXT.random(r).replace("\\", "\\\\").replace("\"", "\\\""))
        else -> t.substring(0, at) + t.substring(minOf(t.length, at + 1 + r.nextInt(8)))
      }
    }
    return t
  }

  @Test
  fun anImportNeverThrowsButARefusalCleansItsTextAndLeavesEveryRepeatingTaskOff() {
    var read = 0
    LinkFuzz.cases(16_901, 3000) { r, _ ->
      val bytes = mutateText(r, file).toByteArray(Charsets.UTF_8).let { if (r.nextInt(30) == 0) it.copyOf(it.size / 2) else it }
      val bundle = try {
        TaskExport.parse(bytes)
      } catch (e: TaskExport.Refused) {
        assertTrue(!e.message.isNullOrBlank() && LinkFuzz.safe(e.message!!))
        return@cases
      }
      read++
      for (t in bundle.tasks) {
        assertTrue("name", t.name.isNotBlank() && t.name.length <= 60 && t.task.isNotBlank())
        assertTrue("task text ${t.name.take(40)} / ${t.task.take(40)}", !notInText.containsMatchIn(t.name) && !notInText.containsMatchIn(t.task))
        // Ruling (Wave 15, TaskImportEdgeTest): an app that is not a package name stays, so the task stays limited.
        assertTrue("apps ${t.apps}", t.apps.toSet().size == t.apps.size)
      }
      for (s in bundle.schedules) assertTrue("schedule $s", s.hour in 0..23 && s.minute in 0..59 && s.days.isNotEmpty() && !notInText.containsMatchIn(s.name + s.task))
      val plan = TaskExport.plan(bundle, tasks.take(r.nextInt(3)), schedules.take(r.nextInt(3)).map { it.task })
      assertTrue("an imported repeating task is always off", plan.schedules.none { it.enabled })
      assertEquals(bundle.tasks.size + bundle.schedules.size, plan.tasks.size + plan.schedules.size + plan.skipped)
      assertTrue("summary", LinkFuzz.safe(plan.summary()))
    }
    assertTrue("only $read files were read: the fuzz must also reach the good path", read > 500)
  }

  @Test
  fun theShieldLineShowsOnlyForOneValidRowThatSaysUntrusted() {
    LinkFuzz.cases(16_902, 5000) { r, _ ->
      val columns = listOf(ShieldRead.COLUMNS, ShieldRead.COLUMNS.shuffled(r), ShieldRead.COLUMNS + "x", ShieldRead.COLUMNS.drop(1)).random(r)
      val rows = listOf(listOf<Any?>(1L, 1L, 5L).map { if (r.nextInt(3) == 0) LinkFuzz.value(r) else it }).let { if (r.nextInt(5) == 0) it + it else it }
      if (!ShieldRead.untrusted(columns, rows)) return@cases
      val v = columns.zip(rows.single()).toMap()
      assertTrue((v["on"] as Number).toLong() == 1L && (v["untrusted_now"] as Number).toLong() == 1L && (v["since"] as Number).toLong() >= 0)
    }
  }

  @Test
  fun inflowsItemNeverReachesTheTaskOnlyTheUntrustedBlock() {
    LinkFuzz.cases(16_903, 3000) { r, _ ->
      fun s(base: String) = if (r.nextInt(3) == 0) base else (LinkFuzz.value(r) as? String ?: "") + LinkFuzz.text(r, r.nextInt(20))
      val item = SuggestionItem(s("WhatsApp"), s("com.whatsapp"), s("Ali"), s("Are you coming?"))
      var task: String? = null
      var untrusted: List<String> = emptyList()
      val begun = SuggestionTask.begin(SuggestionRef(1), item, setOf("com.google.android.gm")) { t, _, u, _ -> task = t; untrusted = u; "run" }
      if (begun is Begin.Failed) return@cases
      assertTrue(task!!.startsWith("In ") && task!!.endsWith(SuggestionTask.TAIL))
      assertTrue("the task holds only a plain app label", task!!.removePrefix("In ").removeSuffix(SuggestionTask.TAIL).all { it.isLetterOrDigit() || it in " .'-" })
      val entry = untrusted.single()
      val (from, message) = entry.split("\n", limit = 2)
      assertTrue("from ${from.map { it.code }.take(30)}", from.startsWith("From: ") && from.length <= 86 && !notInText.containsMatchIn(from) && !from.contains('\t'))
      // The message keeps its line breaks (U+2028 and U+2029 are line breaks too), like any shared text.
      assertTrue("message ${message.length}", message.startsWith("Message: ") && message.length <= 9 + SharedText.TEXT_MAX + 1 && !notInText.containsMatchIn(message.replace('\u2028', '\n').replace('\u2029', '\n')))
    }
  }
}
