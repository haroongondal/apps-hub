package expo.modules.inflowcore.core

import expo.modules.inflowcore.applink.AppLinkGuard.ExtraSpec
import expo.modules.inflowcore.applink.AppLinkGuard.ExtraType
import java.io.File
import java.time.ZoneId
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
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class MemoryReceiptLinkStore : ReceiptLinkStore {
  val links = linkedMapOf<Long, ReceiptLink>()

  override fun get(txnId: Long) = links[txnId]

  override fun put(link: ReceiptLink) {
    links[link.txnId] = link
  }

  override fun remove(txnId: Long) = links.remove(txnId) != null
}

class LinkReceiptTest {
  // Gradle runs module unit tests from the module's android/ folder: five levels up is the repo root.
  private val cases = File("../../../../../packages/app-link-contract/fixtures/link-receipt-extras.json").also {
    assertTrue("fixture not found from ${File(".").absoluteFile}", it.isFile)
  }.let { Json.parseToJsonElement(it.readText()).jsonArray.map { c -> c.jsonObject } }

  private fun value(e: JsonElement): Any? = when (e) {
    is JsonNull -> null
    is JsonArray -> e.map { value(it) }
    is JsonObject -> e.getValue("repeat").jsonPrimitive.content.repeat(e.getValue("n").jsonPrimitive.int) // {"repeat":"x","n":17}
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
    else -> throw AssertionError("unexpected type $s")
  }

  private val item = "0lq3x9k2a7b4c8d1"
  private val other = "0lq3x9k2a7b4c8d2"

  @Test fun theSpecEqualsTheFixtureSpecInEveryRow() {
    assertEquals(12, cases.size)
    for (c in cases) {
      val spec = c.getValue("spec").jsonObject.mapValues { (_, v) ->
        val o = v.jsonObject
        ExtraSpec(type(o.getValue("type").jsonPrimitive.content), o["max"]?.jsonPrimitive?.int, o["required"]?.jsonPrimitive?.boolean ?: false)
      }
      assertEquals(c.getValue("name").jsonPrimitive.content, spec, LinkReceipt.SPEC)
    }
  }

  @Test fun everyFixtureRowGetsTheSameVerdictAndTheNamedReason() {
    for (c in cases) {
      val name = c.getValue("name").jsonPrimitive.content
      val parsed = LinkReceipt.parse(c.getValue("raw").jsonObject.mapValues { value(it.value) })
      if (c.getValue("ok").jsonPrimitive.boolean) assertTrue("$name: $parsed", parsed is LinkReceiptParse.Ok)
      else {
        val reason = (parsed as? LinkReceiptParse.Rejected)?.reason ?: throw AssertionError("$name was accepted")
        assertTrue("$name: $reason", reason.contains(c.getValue("reason").jsonPrimitive.content, ignoreCase = true))
      }
    }
  }

  @Test fun bothIdsComeThroughAsSent() {
    assertEquals(LinkReceiptParse.Ok(LinkReceiptRequest(item, 42)), LinkReceipt.parse(mapOf("nexusItem" to item, "txnId" to 42L)))
    // A Bundle can hold the id as an Int.
    assertEquals(LinkReceiptParse.Ok(LinkReceiptRequest(item, 7)), LinkReceipt.parse(mapOf("nexusItem" to item, "txnId" to 7)))
  }

  @Test fun anythingButANexusItemIdOrAPositiveTxnIdIsRefused() {
    for (bad in listOf("0LQ3X9K2A7B4C8D1", "0lq3x9k2a7b4c8d", "../../../etc/pas", "0lq3x9k2a7b4c8/1", "0lq3x9k2a7b4c8?1", "0lq3x9k2a7b4c8 1", "", "0lq3x9k2a7b4c8١")) {
      assertEquals(bad, LinkReceiptParse.Rejected("nexusItem is not a Nexus item id"), LinkReceipt.parse(mapOf("nexusItem" to bad, "txnId" to 1L)))
    }
    for (bad in listOf(0L, -1L, -9007199254740991L)) {
      assertEquals(LinkReceiptParse.Rejected("txnId must be 1 or more"), LinkReceipt.parse(mapOf("nexusItem" to item, "txnId" to bad)))
    }
    assertTrue(LinkReceipt.parse(mapOf("nexusItem" to item, "txnId" to 9007199254740992L)) is LinkReceiptParse.Rejected)
  }

  // Same key and startActivityForResult are not enough: only Nexus may ask Inflow to link a receipt.
  @Test fun onlyNexusMayStartTheAction() {
    assertEquals("com.haroon.pdfeditor", LinkReceipt.NEXUS_PACKAGE)
    assertTrue(LinkReceipt.callerAllowed("com.haroon.pdfeditor"))
    for (p in listOf(null, "", "com.haroon.deputy", "com.haroon.clipboard", "com.haroon.inflow", "com.haroon.pdfeditor.evil", "com.haroon.pdfedito", "COM.HAROON.PDFEDITOR")) {
      assertFalse(p.toString(), LinkReceipt.callerAllowed(p))
    }
  }

  @Test fun theResultsAreTheOnesLinksTsDeclares() {
    assertEquals(listOf("done", "linked", "cancelled", "cancelled"), listOf(LinkReceipt.STATUS_DONE, LinkReceipt.CODE_LINKED, LinkReceipt.STATUS_CANCELLED, LinkReceipt.CODE_CANCELLED))
    assertEquals("com.haroon.inflow.action.LINK_RECEIPT", LinkReceipt.ACTION)
  }

  // The ledger side: only money out that is not an own transfer, read from Inflow's own store.
  private fun ledger(): Pair<MemoryLedgerStore, Map<String, Long>> {
    val l = MemoryLedgerStore()
    val out = l.add(Parsed(Direction.OUT, 125_000, "PKR", "Meezan 1234", "IMTIAZ SUPER MARKET", null), 1_764_667_800_000, own = false)
    val inn = l.add(Parsed(Direction.IN, 5_000, "PKR", "Meezan 1234", "Ali", null), 1_764_667_800_000, own = false)
    val own = l.add(Parsed(Direction.OUT, 9_000, "PKR", "Meezan 1234", null, null), 1_764_667_800_000, own = true)
    return l to mapOf("out" to out, "in" to inn, "own" to own)
  }

  @Test fun theScreenShowsAPaymentOutAndRefusesEverythingElse() {
    val (l, id) = ledger()
    val req = LinkReceiptRequest(item, id.getValue("out"))
    val ask = LinkReceipt.screen(l.get(id.getValue("out")), null, req) as LinkReceipt.Screen.Ask
    assertEquals(id.getValue("out"), ask.txn.id)
    assertFalse(ask.alreadyThis)
    assertFalse(ask.replaces)
    assertEquals(LinkReceipt.Screen.Gone, LinkReceipt.screen(null, null, req))
    assertEquals(LinkReceipt.Screen.NotPaidOut, LinkReceipt.screen(l.get(id.getValue("in")), null, req))
    assertEquals(LinkReceipt.Screen.NotPaidOut, LinkReceipt.screen(l.get(id.getValue("own")), null, req))
    val t = l.get(id.getValue("out"))
    assertTrue((LinkReceipt.screen(t, ReceiptLink(t!!.id, item, 1), req) as LinkReceipt.Screen.Ask).alreadyThis)
    assertTrue((LinkReceipt.screen(t, ReceiptLink(t.id, other, 1), req) as LinkReceipt.Screen.Ask).replaces)
  }

  @Test fun theScreenLinesComeFromTheLedgerOnly() {
    val (l, id) = ledger()
    val lines = LinkReceipt.lines(l.get(id.getValue("out"))!!, ZoneId.of("Asia/Karachi"))
    assertEquals(listOf("Amount" to "PKR 1,250", "Paid to" to "IMTIAZ SUPER MARKET", "Account" to "Meezan 1234", "Time" to "2 Dec 2025, 14:30"), lines)
    val noName = LinkReceipt.lines(l.get(id.getValue("own"))!!, ZoneId.of("Asia/Karachi"))
    assertEquals(listOf("Amount", "Account", "Time"), noName.map { it.first })
  }

  @Test fun saveWritesOnlyForALinkablePaymentAndReplacesAnOlderLink() {
    val (l, id) = ledger()
    val links = MemoryReceiptLinkStore()
    assertTrue(LinkReceipt.save(l, links, LinkReceiptRequest(other, id.getValue("out")), 1))
    assertTrue(LinkReceipt.save(l, links, LinkReceiptRequest(item, id.getValue("out")), 2))
    assertEquals(mapOf(id.getValue("out") to ReceiptLink(id.getValue("out"), item, 2)), links.links)
    assertFalse(LinkReceipt.save(l, links, LinkReceiptRequest(item, id.getValue("in")), 3))
    assertFalse(LinkReceipt.save(l, links, LinkReceiptRequest(item, id.getValue("own")), 3))
    assertFalse(LinkReceipt.save(l, links, LinkReceiptRequest(item, 999), 3))
    assertEquals(1, links.links.size)
  }

  // The flow: what the Link tap may write.
  private fun flow(save: () -> Boolean) = LinkReceiptFlow(LinkReceiptRequest(item, 1), save)

  @Test fun nothingIsWrittenWhileLockedNoMatterHowOftenLinkIsTapped() {
    var writes = 0
    val f = flow { writes++; true }
    repeat(3) { assertEquals(LinkReceiptFlow.Outcome.Locked, f.link()) }
    assertEquals(0, writes)
  }

  @Test fun nothingIsWrittenWhenTheOwnerCancels() {
    var writes = 0
    flow { writes++; true }.unlocked()
    assertEquals(0, writes)
  }

  @Test fun linkAfterUnlockWritesOnceAndAGoneOrFailedWriteIsReported() {
    var writes = 0
    val f = flow { writes++; true }
    f.unlocked()
    assertEquals(LinkReceiptFlow.Outcome.Linked, f.link())
    assertEquals(LinkReceiptFlow.Outcome.AlreadyLinked, f.link())
    assertEquals(1, writes)

    var answer: () -> Boolean = { false }
    val g = flow { answer() }
    g.unlocked()
    assertEquals(LinkReceiptFlow.Outcome.Gone, g.link())
    answer = { throw IllegalStateException("db") }
    assertEquals(LinkReceiptFlow.Outcome.Failed, g.link())
    answer = { true }
    assertEquals(LinkReceiptFlow.Outcome.Linked, g.link())   // a refused or failed write does not use up the one link
  }

  // "Receipt in Nexus": the explicit address, the sender rule first, and Remove link when Nexus is missing.
  @Test fun theNexusAddressIsBuiltOnlyFromANexusItemId() {
    assertEquals("pdfeditor://scan/$item", LinkReceipt.nexusUri(item))
    for (bad in listOf("x", "0lq3x9k2a7b4c8d1/../..", "0LQ3X9K2A7B4C8D1", "")) assertNull(bad, LinkReceipt.nexusUri(bad))
  }

  @Test fun openStartsOnlyAfterTheTrustCheckAndSaysMissingOtherwise() {
    val started = mutableListOf<String>()
    val link = ReceiptLink(1, item, 1)
    assertEquals(LinkReceipt.NO_LINK, LinkReceipt.open(null, { true }, { started += it }))
    assertEquals(LinkReceipt.NO_LINK, LinkReceipt.open(ReceiptLink(1, "bad/../id", 1), { true }, { started += it }))
    assertEquals(LinkReceipt.MISSING, LinkReceipt.open(link, { false }, { started += it }))
    assertTrue(started.isEmpty())
    assertEquals(LinkReceipt.MISSING, LinkReceipt.open(link, { true }, { throw RuntimeException("no activity") }))
    var checked: String? = null
    assertEquals(LinkReceipt.OPENED, LinkReceipt.open(link, { checked = it; true }, { started += it }))
    assertEquals("pdfeditor://scan/$item", checked)
    assertEquals(listOf("pdfeditor://scan/$item"), started)
    assertEquals(listOf("opened", "missing", "none"), listOf(LinkReceipt.OPENED, LinkReceipt.MISSING, LinkReceipt.NO_LINK))
  }

  // The Activity and the module need a device, so their order is pinned in the source.
  private val main = File("src/main/java/expo/modules/inflowcore")

  @Test fun theActivityChecksTheCallerFirstAndUnlocksOnlyAfterTheFingerprint() {
    val src = File(main, "android/LinkReceiptActivity.kt").also { assertTrue(it.isFile) }.readText()
    val create = src.substringAfter("override fun onCreate(savedInstanceState: Bundle?) {").substringBefore("\n  }\n").lines().map { it.trim() }.filter { it.isNotEmpty() }
    assertEquals("super.onCreate(savedInstanceState)", create[0])
    assertEquals("if (!AppLinkActivityCaller.allowed(this)) return end()", create[1])
    assertEquals("if (!LinkReceipt.callerAllowed(callingPackage)) return end()", create[2])
    val unlock = src.substringAfter("private fun unlock() {").substringBefore("\n  }\n")
    val prompt = unlock.indexOf("val (ok, message) = Lock.authenticate(this@LinkReceiptActivity)")
    val refused = unlock.indexOf("if (!ok) {")
    val back = unlock.indexOf("return@launch end()")
    val unlocked = unlock.indexOf("flow.unlocked()")
    val read = unlock.indexOf("SqlLedgerStore(s.db).get(")
    assertTrue(unlock, prompt >= 0 && prompt < refused && refused < back && back < unlocked && unlocked < read)
    assertEquals(1, Regex("\\.unlocked\\(\\)").findAll(src).count())
    assertEquals(1, Regex("LinkReceipt\\.save\\(").findAll(src).count())
    assertEquals(0, Regex("\\.put\\(|SqlReceiptLinkStore\\(s\\)\\.remove").findAll(src).count())
    assertTrue(src.contains("LinkReceiptFlow(request) {"))
  }

  @Test fun theActivityAnswersWithAStatusAndACodeOnly() {
    val src = File(main, "android/LinkReceiptActivity.kt").readText()
    val puts = Regex("putExtra\\(\"(\\w+)\"").findAll(src).map { it.groupValues[1] }.toSet()
    assertEquals(setOf("status", "code"), puts)
  }

  @Test fun receiptInNexusChecksTheTargetBeforeItStartsAnExplicitIntent() {
    val module = File(main, "InflowCoreModule.kt").readText()
    val body = module.substringAfter("Function(\"openNexusReceipt\")").substringBefore("Function(\"getItem\")")
    assertTrue(body, body.contains("LinkReceipt.open(link, { uri -> AppLinkTarget.trustedActivity(context, nexusView(uri), requireLinkPermission = false) }, { uri -> open(nexusView(uri)) })"))
    assertTrue(module.contains("private fun nexusView(uri: String) = Intent(Intent.ACTION_VIEW, Uri.parse(uri)).setPackage(SiblingPackages.NEXUS)"))
    assertEquals(2, Regex("nexusView\\(uri\\)").findAll(module).count())
  }

  // receipt_links holds only which Nexus receipt goes with which payment: no share, export, briefing or AI code names it.
  @Test fun onlyTheSchemaTheLinkStoreAndTheLedgerDeleteNameTheTable() {
    val users = main.walk().filter { it.isFile && it.extension == "kt" && it.readText().contains("receipt_links") }.map { it.name }.toSet()
    assertEquals(setOf("SqlItemStore.kt", "SqlReceiptLinkStore.kt"), users)
    val ledger = File(main, "android/SqlLedgerStore.kt").readText()
    val delete = ledger.substringAfter("override fun deleteTxn(id: Long) {").substringBefore("\n  }\n")
    assertTrue(delete, delete.indexOf("run(SqlReceiptLinkStore.DELETE, id)") in 0 until delete.indexOf("run(\"DELETE FROM txns WHERE id = ?\", id)"))
    val readers = main.walk().filter { it.isFile && it.extension == "kt" && it.readText().contains("SqlReceiptLinkStore") }.map { it.name }.toSet()
    assertEquals(setOf("SqlReceiptLinkStore.kt", "SqlLedgerStore.kt", "LinkReceiptActivity.kt", "InflowCoreModule.kt"), readers)
  }
}
