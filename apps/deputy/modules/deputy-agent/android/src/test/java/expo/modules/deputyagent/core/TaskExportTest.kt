package expo.modules.deputyagent.core

import java.time.DayOfWeek
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

class TaskExportTest {
  private val chat = SavedTask("c1", "Message me", "Send 'hi' to myself on WhatsApp", listOf("com.whatsapp"))
  private val alarm = SavedTask("a1", "Next alarm", "Open the clock app and tell me my next alarm", emptyList())
  private val nightly = TaskExport.ScheduleEntry("Storage", "Free up storage", 22, 30, setOf(DayOfWeek.MONDAY, DayOfWeek.FRIDAY), true)

  private fun refused(bytes: ByteArray): String = try {
    TaskExport.parse(bytes)
    fail("expected a refusal"); ""
  } catch (e: TaskExport.Refused) {
    e.message!!
  }

  @Test fun roundTripsTasksAndSchedules() {
    val json = TaskExport.export(listOf(chat, alarm), listOf(nightly))
    val bundle = TaskExport.parse(json.toByteArray())
    assertEquals(listOf("Message me" to listOf("com.whatsapp"), "Next alarm" to emptyList<String>()), bundle.tasks.map { it.name to it.apps })
    assertEquals(listOf(chat.task, alarm.task), bundle.tasks.map { it.task })
    val s = bundle.schedules.single()
    assertEquals(nightly, s)
  }

  @Test fun theFileCarriesOnlyTheFormatVersionAndOwnerTypedFields() {
    val json = TaskExport.export(listOf(chat), listOf(nightly))
    assertTrue(json.contains("\"format\":\"deputy-tasks\"") && json.contains("\"version\":1"))
    for (leak in listOf("apiKey", "key", "runId", "route", "screenshot", "createdAt", "\"id\"")) assertFalse(leak, json.contains(leak, ignoreCase = true))
  }

  @Test fun aNewerVersionIsRefused() {
    val msg = refused("""{"format":"deputy-tasks","version":2,"tasks":[],"schedules":[]}""".toByteArray())
    assertTrue(msg, msg.contains("newer Deputy"))
  }

  @Test fun malformedFilesAreRefused() {
    listOf("{oops", "[]", """{"format":"other","version":1,"tasks":[]}""", """{"format":"deputy-tasks","tasks":[]}""", """{"format":"deputy-tasks","version":0}""",
      """{"format":"deputy-tasks","version":1,"tasks":{}}""", """{"format":"deputy-tasks","version":1,"tasks":[],"schedules":[]}""",
      """{"format":"deputy-tasks","version":1,"tasks":[{"name":"","task":"t","apps":[]}]}""").forEach { refused(it.toByteArray()) }
  }

  @Test fun aFileOverOneMegabyteIsRefused() {
    val big = """{"format":"deputy-tasks","version":1,"tasks":[{"name":"n","task":"${"x".repeat(TaskExport.MAX_BYTES)}","apps":[]}]}"""
    assertTrue(refused(big.toByteArray()).contains("1 MB"))
  }

  @Test fun oneBadEntryDoesNotHideTheOthers() {
    val json = """{"format":"deputy-tasks","version":1,"tasks":[{"name":"","task":"t","apps":[]},{"name":"Ok","task":"Do it","apps":[]}],
      "schedules":[{"name":"Bad","task":"t","hour":30,"minute":0,"days":[1],"enabled":true},{"name":"Good","task":"Go","hour":8,"minute":0,"days":[1,2],"enabled":true}]}"""
    val b = TaskExport.parse(json.toByteArray())
    assertEquals(listOf("Ok"), b.tasks.map { it.name })
    assertEquals(listOf("Good"), b.schedules.map { it.name })
  }

  @Test fun importedRepeatingTasksAreSwitchedOffAndDuplicatesSkipped() {
    val bundle = TaskExport.parse(TaskExport.export(listOf(chat, alarm), listOf(nightly, nightly.copy(name = "Other", task = "Clean cache"))).toByteArray())
    val plan = TaskExport.plan(bundle, listOf(SavedTask("z", "Mine", "  ${chat.task} ", emptyList())), listOf(nightly.task))
    assertEquals(listOf(alarm.task), plan.tasks.map { it.task })
    assertEquals(listOf("Clean cache"), plan.schedules.map { it.task })
    assertTrue(plan.schedules.none { it.enabled })
    assertEquals(2, plan.skipped)
    assertEquals("1 saved task, 1 repeating task", plan.summary())
  }

  @Test fun theSummaryNamesWhatWillBeAdded() {
    val t = (1..3).map { SavedTask("i$it", "T$it", "task $it", emptyList()) }
    val s = (1..2).map { TaskExport.ScheduleEntry("S$it", "sched $it", 8, 0, setOf(DayOfWeek.MONDAY), true) }
    assertEquals("3 saved tasks, 2 repeating tasks", TaskExport.plan(TaskExport.Bundle(t, s), emptyList(), emptyList()).summary())
  }

  @Test fun aFileWithEverythingAlreadyHereAddsNothing() {
    val plan = TaskExport.plan(TaskExport.Bundle(listOf(chat), emptyList()), listOf(chat), emptyList())
    assertTrue(plan.isEmpty)
  }

  // Wave 16: a name, task or app that is not text (null, a number) is not "null" or "5": that saved task is left out, never freed.
  @Test fun aSavedTaskWithFieldsThatAreNotTextIsLeftOut() {
    val bundle = TaskExport.parse(
      """{"format":"deputy-tasks","version":1,"tasks":[
        {"name":"No apps","task":"Do it","apps":[null]},
        {"name":null,"task":"Do it","apps":[]},
        {"name":"Num","task":5,"apps":[]},
        {"name":"Good","task":"Do it","apps":["com.whatsapp"]}],
      "schedules":[{"name":null,"task":"Free up storage","hour":22,"minute":30,"days":[1],"enabled":true}]}""".toByteArray(),
    )
    assertEquals(listOf("Good"), bundle.tasks.map { it.name })
    assertTrue(bundle.schedules.isEmpty())
  }
}
