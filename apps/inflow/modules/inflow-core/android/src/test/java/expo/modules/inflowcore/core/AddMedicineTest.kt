package expo.modules.inflowcore.core

import expo.modules.inflowcore.applink.AppLinkGuard.ExtraSpec
import expo.modules.inflowcore.applink.AppLinkGuard.ExtraType
import java.io.File
import java.time.DayOfWeek
import java.time.LocalDate
import java.time.LocalTime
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

class AddMedicineTest {
  // Gradle runs module unit tests from the module's android/ folder: five levels up is the repo root.
  private val cases = File("../../../../../packages/app-link-contract/fixtures/add-medicine-extras.json").also {
    assertTrue("fixture not found from ${File(".").absoluteFile}", it.isFile)
  }.let { Json.parseToJsonElement(it.readText()).jsonArray.map { c -> c.jsonObject } }

  private fun value(e: JsonElement): Any? = when (e) {
    is JsonNull -> null
    is JsonArray -> e.map { value(it) }
    is JsonObject -> e.getValue("repeat").jsonPrimitive.content.repeat(e.getValue("n").jsonPrimitive.int) // {"repeat":"x","n":80}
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

  private fun t(s: String) = LocalTime.parse(s)

  @Test fun theSpecEqualsTheFixtureSpecInEveryRow() {
    assertEquals(16, cases.size)
    for (c in cases) {
      val spec = c.getValue("spec").jsonObject.mapValues { (_, v) ->
        val o = v.jsonObject
        ExtraSpec(type(o.getValue("type").jsonPrimitive.content), o["max"]?.jsonPrimitive?.int, o["required"]?.jsonPrimitive?.boolean ?: false)
      }
      assertEquals(c.getValue("name").jsonPrimitive.content, spec, AddMedicine.SPEC)
    }
  }

  @Test fun everyFixtureRowGetsTheSameVerdictAndTheNamedReason() {
    for (c in cases) {
      val name = c.getValue("name").jsonPrimitive.content
      val parsed = AddMedicine.parse(c.getValue("raw").jsonObject.mapValues { value(it.value) })
      if (c.getValue("ok").jsonPrimitive.boolean) assertTrue("$name: $parsed", parsed is AddMedicineParse.Ok)
      else {
        val reason = (parsed as? AddMedicineParse.Rejected)?.reason ?: throw AssertionError("$name was accepted")
        assertTrue("$name: $reason", reason.contains(c.getValue("reason").jsonPrimitive.content, ignoreCase = true))
      }
    }
  }

  @Test fun everyExtraComesThroughTrimmedAndSourceIsDropped() {
    val ok = AddMedicine.parse(
      mapOf("name" to " Panadol ", "dose" to " 500 mg ", "times" to arrayOf("20:00", "08:00", "08:00"), "note" to "After food", "source" to "Nexus"),
    ) as AddMedicineParse.Ok
    assertEquals(AddMedicineRequest("Panadol", "500 mg", listOf(t("08:00"), t("20:00")), "After food"), ok.request)
  }

  @Test fun aCountFillsInUsualTimesAndTimesWinOverACount() {
    assertEquals(listOf(t("09:00"), t("21:00")), (AddMedicine.parse(mapOf("name" to "n", "timesPerDay" to 2.0)) as AddMedicineParse.Ok).request.times)
    assertEquals(listOf(t("07:30")), (AddMedicine.parse(mapOf("name" to "n", "timesPerDay" to 3L, "times" to listOf("07:30"))) as AddMedicineParse.Ok).request.times)
    for (n in 1..4) assertEquals(n, AddMedicine.usualTimes(n).size)
    assertEquals(emptyList<LocalTime>(), (AddMedicine.parse(mapOf("name" to "n")) as AddMedicineParse.Ok).request.times)
  }

  @Test fun aBlankNameABadCountAndABadTimeAreRefused() {
    assertEquals("name is empty", (AddMedicine.parse(mapOf("name" to "  ")) as AddMedicineParse.Rejected).reason)
    for (n in listOf(0L, 5L, -1L)) assertEquals("timesPerDay must be 1 to 4", (AddMedicine.parse(mapOf("name" to "n", "timesPerDay" to n)) as AddMedicineParse.Rejected).reason)
    for (bad in listOf("8am", "24:00", "8:00", "")) assertEquals(bad, "times must be HH:MM", (AddMedicine.parse(mapOf("name" to "n", "times" to listOf(bad))) as AddMedicineParse.Rejected).reason)
  }

  @Test fun aBlankNoteIsNoNoteAndNoDoseIsAnEmptyField() {
    val r = (AddMedicine.parse(mapOf("name" to "n", "note" to "  ")) as AddMedicineParse.Ok).request
    assertNull(r.note)
    assertEquals("", r.dose)
  }

  @Test fun theResultsAreTheOnesLinksTsDeclares() {
    assertEquals(listOf("done", "added", "cancelled", "cancelled"), listOf(AddMedicine.STATUS_DONE, AddMedicine.CODE_ADDED, AddMedicine.STATUS_CANCELLED, AddMedicine.CODE_CANCELLED))
    assertEquals("com.haroon.inflow.action.ADD_MEDICINE", AddMedicine.ACTION)
  }

  // The flow: what the Add tap may write, through the same Medicines.save the app's own Add uses.
  private val today = LocalDate.of(2026, 12, 2)
  private val request = AddMedicineRequest("Panadol", "500 mg", listOf(t("09:00"), t("21:00")), "After food")

  private fun flow(store: MemoryMedicineStore, fail: () -> Boolean = { false }) =
    AddMedicineFlow(request) { m -> if (fail()) throw IllegalStateException("db") else Medicines.save(store, m, 1L) }

  @Test fun nothingIsWrittenWhileLockedNoMatterHowOftenAddIsTapped() {
    val store = MemoryMedicineStore()
    val f = flow(store)
    repeat(3) { assertEquals(AddMedicineFlow.Outcome.Locked, f.add("Panadol", "500 mg", "09:00, 21:00", today)) }
    assertTrue(store.meds.isEmpty())
  }

  @Test fun nothingIsWrittenWhenTheOwnerCancels() {
    val store = MemoryMedicineStore()
    flow(store).unlocked()
    assertTrue(store.meds.isEmpty())
  }

  @Test fun addAfterUnlockWritesExactlyOneMedicineEveryDayFromToday() {
    val store = MemoryMedicineStore()
    val f = flow(store)
    f.unlocked()
    assertEquals(AddMedicineFlow.Outcome.Added, f.add(" Panadol Extra ", "1 tablet", "21:00, 09:00", today))
    assertEquals(AddMedicineFlow.Outcome.AlreadyAdded, f.add("Panadol Extra", "1 tablet", "09:00", today))
    val m = store.meds.values.single()
    assertEquals("Panadol Extra", m.name)
    assertEquals("1 tablet", m.dose)
    assertEquals(listOf(t("09:00"), t("21:00")), m.times)
    assertEquals(DayOfWeek.values().toSet(), m.days)
    assertEquals(today, m.startDay)
    assertNull(m.endDay)
  }

  @Test fun theAppsOwnChecksAnswerInPlainWordsAndAFailedWriteIsReported() {
    val store = MemoryMedicineStore()
    var fail = false
    val f = flow(store) { fail }
    f.unlocked()
    assertEquals(AddMedicineFlow.Outcome.Invalid("Write the dose, for example 1 tablet."), f.add("Panadol", " ", "09:00", today))
    assertEquals(AddMedicineFlow.Outcome.Invalid("Add at least one time of day."), f.add("Panadol", "1 tablet", "", today))
    assertEquals(AddMedicineFlow.Outcome.Invalid("Write times as hours and minutes, like 08:30."), f.add("Panadol", "1 tablet", "9am", today))
    fail = true
    assertEquals(AddMedicineFlow.Outcome.Failed, f.add("Panadol", "1 tablet", "09:00", today))
    fail = false
    assertEquals(AddMedicineFlow.Outcome.Added, f.add("Panadol", "1 tablet", "09:00", today))   // a refused or failed write does not use up the one add
    assertEquals(1, store.meds.size)
  }

  // The Activity needs a device, so its order is pinned in the source: the caller check is the first thing after super, the flow unlocks only
  // after a failed prompt has returned, and the screen saves only through the flow.
  @Test fun theActivityChecksTheCallerFirstAndUnlocksOnlyAfterTheFingerprint() {
    val src = File("src/main/java/expo/modules/inflowcore/android/AddMedicineActivity.kt").also { assertTrue(it.isFile) }.readText()
    val create = src.substringAfter("override fun onCreate(savedInstanceState: Bundle?) {").substringBefore("\n  }\n").lines().map { it.trim() }.filter { it.isNotEmpty() }
    assertEquals("super.onCreate(savedInstanceState)", create[0])
    assertEquals("if (!AppLinkActivityCaller.allowed(this)) return end()", create[1])
    val unlock = src.substringAfter("private fun unlock() {").substringBefore("\n  }\n")
    val prompt = unlock.indexOf("val (ok, message) = Lock.authenticate(this@AddMedicineActivity)")
    val refused = unlock.indexOf("if (!ok) {")
    val back = unlock.indexOf("return@launch end()")
    val unlocked = unlock.indexOf("flow.unlocked()")
    assertTrue(unlock, prompt >= 0 && prompt < refused && refused < back && back < unlocked)
    assertEquals(1, Regex("\\.unlocked\\(\\)").findAll(src).count())
    assertEquals(1, Regex("Medicines\\.save\\(").findAll(src).count())
    assertTrue(src.contains("AddMedicineFlow(request) { m ->"))
  }

  // Inbound only: the screen answers with a status and a code, never with what was saved.
  @Test fun theActivityAnswersWithAStatusAndACodeOnly() {
    val src = File("src/main/java/expo/modules/inflowcore/android/AddMedicineActivity.kt").readText()
    val puts = Regex("putExtra\\(\"(\\w+)\"").findAll(src).map { it.groupValues[1] }.toSet()
    assertEquals(setOf("status", "code"), puts)
  }
}
