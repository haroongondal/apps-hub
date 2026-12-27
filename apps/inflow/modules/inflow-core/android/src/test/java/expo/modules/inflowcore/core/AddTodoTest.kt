package expo.modules.inflowcore.core

import expo.modules.inflowcore.applink.AppLinkGuard.ExtraSpec
import expo.modules.inflowcore.applink.AppLinkGuard.ExtraType
import java.io.File
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class AddTodoTest {
  // Gradle runs module unit tests from the module's android/ folder: five levels up is the repo root.
  private val cases = fixture("add-todo-extras.json")
  private val manyCases = fixture("add-todos-extras.json")

  private fun fixture(name: String) = File("../../../../../packages/app-link-contract/fixtures/$name").also {
    assertTrue("fixture not found from ${File(".").absoluteFile}", it.isFile)
  }.let { Json.parseToJsonElement(it.readText()).jsonArray.map { c -> c.jsonObject } }

  private fun value(e: JsonElement): Any? = when (e) {
    is JsonNull -> null
    is JsonArray -> e.map { value(it) }
    is JsonObject -> e.getValue("repeat").jsonPrimitive.content.repeat(e.getValue("n").jsonPrimitive.int) // {"repeat":"x","n":200}
    is JsonPrimitive -> when {
      e.isString -> e.content
      e.content == "true" || e.content == "false" -> e.content.toBoolean()
      e.content.any { it == '.' || it == 'e' || it == 'E' } -> e.content.toDouble()
      else -> e.content.toLong()
    }
  }

  private fun type(s: String) = when (s) {
    "string" -> ExtraType.STRING
    "long" -> ExtraType.LONG
    "stringArray" -> ExtraType.STRING_ARRAY
    else -> throw AssertionError("unexpected type $s")
  }

  @Test fun theSpecEqualsTheFixtureSpecInEveryRow() {
    assertEquals(13, cases.size)
    assertEquals(11, manyCases.size)
    for ((c, want) in cases.map { it to AddTodo.SPEC } + manyCases.map { it to AddTodos.SPEC }) {
      val spec = c.getValue("spec").jsonObject.mapValues { (_, v) ->
        val o = v.jsonObject
        ExtraSpec(type(o.getValue("type").jsonPrimitive.content), o["max"]?.jsonPrimitive?.int, o["required"]?.jsonPrimitive?.boolean ?: false)
      }
      assertEquals(c.getValue("name").jsonPrimitive.content, spec, want)
    }
  }

  @Test fun everyFixtureRowGetsTheSameVerdictAndTheNamedReason() {
    for (c in cases) {
      val name = c.getValue("name").jsonPrimitive.content
      val parsed = AddTodo.parse(c.getValue("raw").jsonObject.mapValues { value(it.value) })
      if (c.getValue("ok").jsonPrimitive.boolean) assertTrue(name, parsed is AddTodoParse.Ok)
      else {
        val reason = (parsed as? AddTodoParse.Rejected)?.reason ?: throw AssertionError("$name was accepted")
        assertTrue("$name: $reason", reason.contains(c.getValue("reason").jsonPrimitive.content, ignoreCase = true))
      }
    }
  }

  @Test fun everyListFixtureRowGetsTheSameVerdict() {
    for (c in manyCases) {
      val parsed = AddTodos.parse(c.getValue("raw").jsonObject.mapValues { value(it.value) })
      assertEquals(c.getValue("name").jsonPrimitive.content, c.getValue("ok").jsonPrimitive.boolean, parsed != null)
    }
  }

  @Test fun aListKeepsEachTitlesOwnTimeAndRefusesWhatDoesNotLineUp() {
    assertEquals(listOf(AddTodoRequest("Book the photographer", 1799488800000L, null), AddTodoRequest("Send the date", null, null)), AddTodos.parse(mapOf("titles" to arrayOf(" Book the photographer", "Send the date"), "dueAts" to arrayOf("1799488800000", ""))))
    assertEquals(listOf(null, null), AddTodos.parse(mapOf("titles" to listOf("a", "b")))!!.map { it.dueAt })
    for (bad in listOf(
      mapOf("titles" to emptyList<String>()), mapOf("titles" to listOf("a", "  ")), mapOf("titles" to listOf("a", "b"), "dueAts" to listOf("1")), mapOf("titles" to listOf("a"), "dueAts" to emptyList<String>()),
      mapOf("titles" to listOf("a"), "dueAts" to listOf("tomorrow")), mapOf("titles" to listOf("a"), "dueAts" to listOf("-5")), mapOf("titles" to listOf("a"), "dueAts" to listOf("9".repeat(16))), mapOf("titles" to listOf("a"), "dueAts" to listOf("۱۲")),
    )) assertNull(bad.toString(), AddTodos.parse(bad))
  }

  @Test fun oneTapWritesTheTickedOnesTogetherAndNothingBeforeTheUnlock() {
    val saves = mutableListOf<List<Pair<String, Long?>>>()
    val flow = AddTodoFlow(listOf(AddTodoRequest("a", 5L, null), AddTodoRequest("b", null, null), AddTodoRequest("c", 7L, null))) { saves += it }
    assertEquals(AddTodoFlow.Outcome.LOCKED, flow.add(listOf("a", "b", "c")))
    flow.unlocked()
    assertEquals(AddTodoFlow.Outcome.EMPTY, flow.add(listOf(null, null, null)))
    assertEquals(emptyList<List<Pair<String, Long?>>>(), saves)
    assertEquals(AddTodoFlow.Outcome.ADDED, flow.add(listOf("a", null, "c")))
    assertEquals(AddTodoFlow.Outcome.ALREADY_ADDED, flow.add(listOf("a", null, "c")))
    assertEquals(listOf(listOf<Pair<String, Long?>>("a" to 5L, "c" to 7L)), saves)
  }

  @Test fun everyExtraComesThroughAndSourceIsDropped() {
    val ok = AddTodo.parse(mapOf("title" to "Claim the warranty", "dueAt" to 1764000000000L, "note" to "Receipt is in Nexus", "source" to "nexus")) as AddTodoParse.Ok
    assertEquals(AddTodoRequest("Claim the warranty", 1764000000000L, "Receipt is in Nexus"), ok.request)
  }

  @Test fun theTitleIsTrimmedAndATitleOfSpacesIsRefused() {
    assertEquals("Pay rent", (AddTodo.parse(mapOf("title" to "  Pay rent \n")) as AddTodoParse.Ok).request.title)
    for (t in listOf("", " ", "  \t\n ")) assertEquals("title is empty", (AddTodo.parse(mapOf("title" to t)) as AddTodoParse.Rejected).reason)
  }

  @Test fun aBlankNoteIsNoNote() {
    assertNull((AddTodo.parse(mapOf("title" to "t", "note" to "  ")) as AddTodoParse.Ok).request.note)
  }

  @Test fun aDoubleDueDateFromTheReactNativeBridgeIsAccepted() {
    assertEquals(1764000000000L, (AddTodo.parse(mapOf("title" to "t", "dueAt" to 1764000000000.0)) as AddTodoParse.Ok).request.dueAt)
  }

  @Test fun theResultsAreTheOnesLinksTsDeclares() {
    assertEquals(listOf("done", "added", "cancelled", "cancelled"), listOf(AddTodo.STATUS_DONE, AddTodo.CODE_ADDED, AddTodo.STATUS_CANCELLED, AddTodo.CODE_CANCELLED))
    assertEquals("com.haroon.inflow.action.ADD_TODO", AddTodo.ACTION)
    assertEquals("com.haroon.inflow.action.ADD_TODOS", AddTodos.ACTION)
  }

  // The flow: what the Add tap may write.
  private class Saved {
    val rows = mutableListOf<Pair<String, Long?>>()
    var fail = false
    val save: (String, Long?) -> Unit = { t, d -> if (fail) throw IllegalStateException("db") else rows.add(t to d) }
  }

  private val request = AddTodoRequest("Renew the car insurance", 1764000000000L, "note")

  @Test fun nothingIsWrittenWhileLockedNoMatterHowOftenAddIsTapped() {
    val saved = Saved()
    val flow = AddTodoFlow(request, saved.save)
    repeat(3) { assertEquals(AddTodoFlow.Outcome.LOCKED, flow.add("Renew the car insurance")) }
    assertEquals(emptyList<Pair<String, Long?>>(), saved.rows)
  }

  @Test fun nothingIsWrittenWhenTheOwnerCancelsOrNeverTapsAdd() {
    val saved = Saved()
    AddTodoFlow(request, saved.save).unlocked()   // unlocked, then the owner taps Cancel or Back: add is never called
    assertEquals(0, saved.rows.size)
  }

  @Test fun addAfterUnlockWritesExactlyOneRowWithTheEditedTitleAndTheDueDate() {
    val saved = Saved()
    val flow = AddTodoFlow(request, saved.save)
    flow.unlocked()
    assertEquals(AddTodoFlow.Outcome.ADDED, flow.add("  Renew the car insurance by Friday "))
    assertEquals(AddTodoFlow.Outcome.ALREADY_ADDED, flow.add("Renew the car insurance by Friday"))
    assertEquals(listOf("Renew the car insurance by Friday" to 1764000000000L), saved.rows)
  }

  @Test fun anEmptiedTitleIsNotWrittenAndAFailedWriteIsReportedNotHidden() {
    val saved = Saved()
    val flow = AddTodoFlow(request, saved.save)
    flow.unlocked()
    assertEquals(AddTodoFlow.Outcome.EMPTY, flow.add("   "))
    saved.fail = true
    assertEquals(AddTodoFlow.Outcome.FAILED, flow.add("x"))
    saved.fail = false
    assertEquals(AddTodoFlow.Outcome.ADDED, flow.add("x"))   // a failed write does not use up the one add
    assertEquals(1, saved.rows.size)
  }

  // The Activity needs a device, so its order is pinned in the source: the caller check is the first thing after super, and the flow unlocks only after a failed prompt has returned.
  @Test fun theActivityChecksTheCallerFirstAndUnlocksOnlyAfterTheFingerprint() {
    val src = File("src/main/java/expo/modules/inflowcore/android/AddTodoActivity.kt").also { assertTrue(it.isFile) }.readText()
    val create = src.substringAfter("override fun onCreate(savedInstanceState: Bundle?) {").substringBefore("\n  }\n").lines().map { it.trim() }.filter { it.isNotEmpty() }
    assertEquals("super.onCreate(savedInstanceState)", create[0])
    assertEquals("if (!AppLinkActivityCaller.allowed(this)) return end()", create[1])
    val unlock = src.substringAfter("private fun unlock() {").substringBefore("\n  }\n")
    val prompt = unlock.indexOf("val (ok, message) = Lock.authenticate(this@AddTodoActivity)")
    val refused = unlock.indexOf("if (!ok) {")
    val back = unlock.indexOf("return@launch end()")
    val unlocked = unlock.indexOf("flow.unlocked()")
    assertTrue(unlock, prompt >= 0 && prompt < refused && refused < back && back < unlocked)
    assertEquals(1, Regex("\\.unlocked\\(\\)").findAll(src).count())
    // ADD_TODOS is the same screen: it changes only how the extras are read, and the list is saved all or none.
    assertEquals("class AddTodosActivity : AddTodoActivity() {\n  override fun requests(raw: Map<String, Any?>): List<AddTodoRequest>? = AddTodos.parse(raw)\n}", src.substring(src.indexOf("class AddTodosActivity")).trim())
    assertTrue(src.contains("store.inTransaction { rows.forEach { (text, dueAt) -> store.addTodo(text, dueAt) } }"))
  }
}
