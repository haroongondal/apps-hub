package expo.modules.inflowcore.core

import java.io.File
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.long
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Inflow's side of the cross-app flows in packages/app-link-contract/fixtures/flows: what Inflow sends must equal the fixture
 * (Deputy, Halo and Nexus read the same file), and what other apps send Inflow must open its screens without saving anything.
 */
class FlowFixturesTest {
  companion object {
    // Gradle runs module unit tests from the module's android/ folder: five levels up is the repo root.
    fun flow(name: String): JsonObject {
      val f = File("../../../../../packages/app-link-contract/fixtures/flows/$name")
      assertTrue("fixture not found from ${File(".").absoluteFile}", f.isFile)
      return Json.parseToJsonElement(f.readText()).jsonObject
    }

    /** JSON to what a cursor or an intent carries: whole numbers as Long, text as String, null as null. */
    fun value(e: JsonElement?): Any? = when (e) {
      null, is JsonNull -> null
      is JsonArray -> e.map(::value)
      is JsonObject -> e.mapValues { value(it.value) }
      is JsonPrimitive -> if (e.isString) e.content else e.content.toLongOrNull() ?: e.content.toBooleanStrictOrNull() ?: e.content.toDouble()
    }

    @Suppress("UNCHECKED_CAST")
    fun map(e: JsonElement?): Map<String, Any?> = value(e) as Map<String, Any?>

    fun JsonObject.str(k: String): String? = (this[k] as? JsonPrimitive)?.takeIf { it.isString }?.content
    fun JsonObject.num(k: String): Long? = (this[k] as? JsonPrimitive)?.takeIf { !it.isString }?.content?.toLongOrNull()
    fun JsonObject.list(k: String): List<JsonObject> = this.getValue(k).jsonArray.map { it.jsonObject }
  }

  // ---- Inflow suggestion -> PROPOSE_TASK (Deputy's FlowFixturesTest reads the same extras) ----

  @Test fun aWaitingBillProposesExactlyTheFixtureExtras() {
    val f = flow("propose-task.json")
    val fixed = f.getValue("fixedTasks").jsonObject.str("inflowBill")
    assertEquals(ProposeTaskExtras.BILL_TASK, fixed)
    for (c in f.list("inflowBills")) {
      val name = c.str("name")
      val extras = ProposeTaskExtras.forBill(c.num("suggestionId")!!, c.str("payee"), c.num("dueAt"), ZoneId.of(c.str("zone")))
      assertEquals(name, map(c["extras"]), extras)
      // The payee is someone else's words: it travels only in `context`, never in the task Deputy treats as the owner's.
      assertEquals(name, ProposeTaskExtras.BILL_TASK, extras!!["task"])
      // No apps, and no amount: only the payee's saved name and the due date, as the context lines.
      assertTrue(name, setOf("task", "context", "ref").containsAll(extras.keys))
      (extras["context"] as String?)?.split(Regex("(?<=\\.) (?=Due: )"))?.forEach { assertTrue("$name: $it", it.startsWith("Payee: ") || it.startsWith("Due: ")) }
    }
  }

  // ---- Inflow briefing -> Halo (Halo's FlowFixturesTest reads the same rows) ----

  private fun briefingInputs(f: JsonObject, zone: ZoneId, healthOn: Boolean): BriefingInputs {
    val i = f.getValue("inputs").jsonObject
    val due = i.list("due").map { DueThing(it.num("id")!!, if (it.str("kind") == "bill") SuggestionKind.BILL else SuggestionKind.EVENT, it.num("dueAt")!!) }
    val txns = i.list("txnsYesterday").map {
      Txn(it.num("id")!!, if (it.str("direction") == "out") Direction.OUT else Direction.IN, it.num("amountMinor")!!, it.str("currency")!!, "HBL ****9012", null, null, it.num("at")!!, (it["own"] as JsonPrimitive).content == "true", false, null, emptySet())
    }
    val others = i.list("others").map { o -> AppLine(BriefingKind.values().first { it.key == o.str("kind") }, o.str("text")!!) }
    val dose = i.num("nextDoseAt")
    val steps = i.num("stepsToday")
    val todos = i.num("todosDueToday")!!.toInt()
    return object : BriefingInputs {
      override val healthOn = healthOn
      override fun due() = due
      override fun txns(from: Long, to: Long) = txns.filter { it.at in from until to }
      override fun todos(before: Long) = emptyList<OpenTodo>()
      override fun todosDue(from: Long, to: Long) = todos
      override fun health() = object : BriefingHealth {
        override fun nextDoseAt(now: Long, zone: ZoneId) = dose
        override fun steps(day: LocalDate) = steps
      }
      override fun others() = others
    }
  }

  private fun served(f: JsonObject, healthOn: Boolean, shareOn: Boolean = true): List<Map<String, Any?>> {
    val zone = ZoneId.of(f.str("zone"))
    val now = f.num("now")!!
    val snapshot = BriefingSnapshot.parse(BriefingSnapshot(now, Briefing.build(briefingInputs(f, zone, healthOn), now, zone)).toJson())
    val columns = f.getValue("columns").jsonArray.map { it.jsonPrimitive.content }
    assertEquals(BriefingShare.COLUMNS.toList(), columns)
    return BriefingShare.serve(shareOn, healthOn, snapshot).map { row -> columns.zip(row.map { if (it is Int) it.toLong() else it }).toMap() }
  }

  @Test fun theBriefingInflowServesHaloEqualsTheFixtureRows() {
    val f = flow("briefing.json")
    val rows = f.getValue("rows").jsonArray.map(::map)
    assertEquals(rows, served(f, healthOn = true))
    // Health off: the medicine and steps lines never reach Halo, whatever the snapshot held.
    assertEquals(rows.filter { it["kind"] != "medicine" && it["kind"] != "steps" }, served(f, healthOn = false))
    assertTrue("share off serves nothing", served(f, healthOn = true, shareOn = false).isEmpty())
    for (r in rows) {
      val kind = BriefingKind.values().first { it.key == r["kind"] }
      assertTrue("a personal kind is always served as personal: $r", kind.personal == 0 || r["personal"] == 1L)
      assertTrue("at most 60 characters: $r", (r["text"] as String).length <= Briefing.MAX_TEXT)
    }
  }

  // ---- Nexus Minutes -> ADD_TODO and ADD_MEDICINE -> Inflow's screens ----

  @Test fun nexusToDosOpenInflowsScreenAndSaveOnlyOnTheOwnersTap() {
    for (c in flow("minutes-actions.json").list("addTodo")) {
      val name = c.str("name")
      if (c["extras"] is JsonNull) continue // Nexus shows no button
      val parsed = AddTodo.parse(map(c["extras"]))
      assertTrue("$name: $parsed", parsed is AddTodoParse.Ok)
      val req = (parsed as AddTodoParse.Ok).request
      val want = c.getValue("inflow").jsonObject
      assertEquals(name, want.str("title"), req.title)
      assertEquals(name, want.num("dueAt"), req.dueAt)
      assertEquals(name, want.str("note")?.trim(), req.note)
      val saved = mutableListOf<Pair<String, Long?>>()
      val flow = AddTodoFlow(req) { text, due -> saved += text to due }
      assertEquals(AddTodoFlow.Outcome.LOCKED, flow.add(req.title))
      assertTrue("nothing is saved before the fingerprint and the Add tap", saved.isEmpty())
      flow.unlocked()
      assertTrue("unlocking alone saves nothing", saved.isEmpty())
      assertEquals(AddTodoFlow.Outcome.ADDED, flow.add(req.title))
      assertEquals(AddTodoFlow.Outcome.ALREADY_ADDED, flow.add(req.title))
      // The note is shown, never saved: only the title the owner left and Nexus's real due date are written.
      assertEquals(listOf(req.title to req.dueAt), saved)
    }
  }

  @Test fun nexusAddAllOpensInflowsListAndSavesItTogetherOnlyOnTheOwnersTap() {
    for (c in flow("minutes-actions.json").list("addTodos")) {
      val name = c.str("name")
      if (c["extras"] is JsonNull) continue // Nexus shows no button
      val requests = AddTodos.parse(map(c["extras"])) ?: throw AssertionError("$name was refused")
      val want = c.list("inflow").map { it.str("title")!! to it.num("dueAt") }
      assertEquals(name, want, requests.map { it.title to it.dueAt })
      val saved = mutableListOf<Pair<String, Long?>>()
      val flow = AddTodoFlow(requests) { saved += it }
      assertEquals(AddTodoFlow.Outcome.LOCKED, flow.add(requests.map { it.title }))
      flow.unlocked()
      assertTrue(name, saved.isEmpty())
      assertEquals(AddTodoFlow.Outcome.ADDED, flow.add(requests.map { it.title }))
      assertEquals(name, want, saved)
    }
  }

  @Test fun nexusMedicinesOpenInflowsScreenWithTheirTimesAndSaveOnlyOnTheOwnersTap() {
    val today = LocalDate.of(2026, 12, 2)
    for (c in flow("minutes-actions.json").list("addMedicine")) {
      val name = c.str("name")
      if (c["extras"] is JsonNull) continue
      val parsed = AddMedicine.parse(map(c["extras"]))
      assertTrue("$name: $parsed", parsed is AddMedicineParse.Ok)
      val req = (parsed as AddMedicineParse.Ok).request
      val want = c.getValue("inflow").jsonObject
      assertEquals(name, want.str("name"), req.name)
      assertEquals(name, want.str("dose"), req.dose)
      assertEquals(name, want.getValue("times").jsonArray.map { LocalTime.parse(it.jsonPrimitive.content) }, req.times)
      assertEquals(name, want.str("note"), req.note)
      val saved = mutableListOf<Map<String, Any?>>()
      val flow = AddMedicineFlow(req) { saved += it; null }
      assertEquals(AddMedicineFlow.Outcome.Locked, flow.add(req.name, req.dose, AddMedicine.timesText(req.times), today))
      flow.unlocked()
      assertTrue(saved.isEmpty())
      assertEquals(AddMedicineFlow.Outcome.Added, flow.add(req.name, req.dose, AddMedicine.timesText(req.times), today))
      assertEquals(AddMedicineFlow.Outcome.AlreadyAdded, flow.add(req.name, req.dose, AddMedicine.timesText(req.times), today))
      assertEquals(1, saved.size)
      assertFalse("the note is shown, not saved", saved[0].containsKey("note"))
    }
  }

  // ---- Inflow debits -> Nexus -> LINK_RECEIPT -> Inflow ----

  private fun txns(f: JsonObject): List<Txn> = f.list("txns").map {
    Txn(
      it.num("id")!!, if (it.str("direction") == "out") Direction.OUT else Direction.IN, it.num("amountMinor")!!, it.str("currency")!!, it.str("account")!!,
      it.str("counterparty"), null, it.num("at")!!, (it["own"] as JsonPrimitive).content == "true", false, null, emptySet(), label = it.str("label"),
    )
  }

  @Test fun theDebitsInflowServesNexusEqualTheFixtureAndCarryNoAccountNumber() {
    val f = flow("receipt-link.json")
    val now = f.num("now")!!
    val columns = NexusShares.DEBITS_COLUMNS.toList()
    val rows = txns(f).mapNotNull { NexusShares.debitRow(it, now) }.map { columns.zip(it.toList()).toMap() }
    assertEquals(f.getValue("debits").jsonArray.map(::map), rows)
    for (r in rows) assertFalse("no more than the last four digits: $r", Regex("\\d{5,}").containsMatchIn(r["account"] as String))
  }

  @Test fun aMatchedReceiptLinksOnlyAfterTheFingerprintAndTheLinkTap() {
    val f = flow("receipt-link.json")
    val extras = map(f["extras"])
    assertEquals("two opaque ids only", setOf("nexusItem", "txnId"), extras.keys)
    val parsed = LinkReceipt.parse(extras)
    assertTrue("$parsed", parsed is LinkReceiptParse.Ok)
    val req = (parsed as LinkReceiptParse.Ok).request
    val ledger = MemoryLedgerStore().apply { txns(f).forEach { txns[it.id] = it } }
    val links = MemoryReceiptLinkStore()
    val screen = LinkReceipt.screen(ledger.get(req.txnId), links.get(req.txnId), req)
    assertTrue("$screen", screen is LinkReceipt.Screen.Ask)
    // The screen shows the payment from Inflow's own ledger, not anything Nexus sent.
    assertEquals("PKR 2,450", LinkReceipt.lines((screen as LinkReceipt.Screen.Ask).txn, ZoneId.of("Asia/Karachi")).first().second)
    val flow = LinkReceiptFlow(req) { LinkReceipt.save(ledger, links, req, f.num("now")!!) }
    assertEquals(LinkReceiptFlow.Outcome.Locked, flow.link())
    flow.unlocked()
    assertTrue("nothing linked before the tap", links.links.isEmpty())
    assertEquals(LinkReceiptFlow.Outcome.Linked, flow.link())
    assertEquals(LinkReceiptFlow.Outcome.AlreadyLinked, flow.link())
    assertEquals(mapOf(req.txnId to ReceiptLink(req.txnId, req.nexusItem, f.num("now")!!)), links.links.toMap())
    assertEquals("pdfeditor://scan/${req.nexusItem}", LinkReceipt.nexusUri(links.get(req.txnId)!!.nexusItem))
    // The same ids pointed at a payment that is not money out (own transfer, money in) never link.
    for (other in listOf(502L, 503L)) {
      val r = LinkReceiptRequest(req.nexusItem, other)
      assertEquals(LinkReceipt.Screen.NotPaidOut, LinkReceipt.screen(ledger.get(other), null, r))
      assertFalse(LinkReceipt.save(ledger, links, r, 0))
    }
  }

  // ---- HomeNet who_is_home -> Inflow's briefing line ----

  @Test fun homeNetsWhoIsHomeBecomesOnePersonalLineWithTheOwnersTagsOnly() {
    val f = flow("homenet.json")
    val rows = f.getValue("whoIsHome").jsonObject.getValue("rows").jsonArray.map(::map)
    val line = BriefingReaders.home(rows)
    assertNotNull(line)
    val want = f.getValue("inflowLine").jsonObject
    assertEquals(want.str("kind"), line!!.kind.key)
    assertEquals(want.str("text"), line.text)
    val row = BriefingShare.row(BriefingLine(BriefingKind.HOME.code * Briefing.ID_BLOCK, line.kind.key, line.text, null, 0))!!
    assertEquals("served as personal even when built as not", want.num("personal"), (row[4] as Int).toLong())
    val state = f.getValue("state").jsonObject
    val addresses = state.list("people").flatMap { p -> p.getValue("ips").jsonArray.map { it.jsonPrimitive.content } } +
      state.list("alerts").map { it.str("ip")!! }
    assertTrue(addresses.none { line.text.contains(it) })
  }

  // ---- TunnelWall shield -> Inflow's payment line ----

  @Test fun tunnelWallsShieldRowsGiveInflowsLineOnlyForAnUntrustedNetwork() {
    val f = flow("shield.json")
    val columns = f.getValue("columns").jsonArray.map { it.jsonPrimitive.content }
    assertEquals(ShieldRead.COLUMNS, columns)
    assertEquals(ShieldRead.LINE, f.str("line"))
    for (c in f.list("cases")) {
      val rows = c.getValue("rows").jsonArray.map { r -> columns.map { map(r)[it] } }
      assertEquals(c.str("name"), (c["showLine"] as JsonPrimitive).content == "true", ShieldRead.untrusted(columns, rows))
      // Through the reader: an untrusted provider is never queried, whatever it would have said.
      var queried = false
      assertFalse(ShieldRead.read({ false }, { queried = true; columns to rows }))
      assertFalse(queried)
    }
  }

  @Test fun fixtureNumbersAreReadAsLongs() {
    assertEquals(5L, value(Json.parseToJsonElement("5")))
    assertNull(value(JsonNull))
    assertEquals(5L, (Json.parseToJsonElement("{\"a\":5}").jsonObject["a"] as JsonPrimitive).long)
  }
}
