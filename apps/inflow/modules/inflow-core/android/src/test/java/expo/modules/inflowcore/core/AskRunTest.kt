package expo.modules.inflowcore.core

import expo.modules.aihubclient.core.Kinds
import java.time.DayOfWeek
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.LocalTime
import java.time.ZoneId
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

// Health text goes to AI hub only from Ask with its switch on. Every request the hub gets is recorded, and the health canaries are everywhere in the stores.
class AskRunTest {
  private val zone = ZoneId.of("Asia/Karachi")
  private fun at(s: String) = LocalDateTime.parse(s).atZone(zone).toInstant().toEpochMilli()
  private val now = at("2026-11-14T10:30")

  private val health = MemoryHealthStore().apply { rows["2026-11-10"] = HealthDay("2026-11-10", 48_213, 401, 71, 57) }
  private val meds = MemoryMedicineStore().apply {
    insert(Medicine(0, "CANARY-MEDICINE", "CANARY-DOSE", listOf(LocalTime.of(8, 0)), DayOfWeek.values().toSet(), LocalDate.parse("2026-11-01"), null, createdAt = at("2026-10-30T00:00")))
  }

  private val requests = mutableListOf<String>()
  private var hub: (Int) -> String = { n -> if (n == 1) FakeHub.reply("""{"from":"2026-11-01","to":"2026-11-14","apps":["sms.app","made.up"],"money":false}""") else FakeHub.reply(" You slept well. ") }
  private var cap = false
  private var foundPkgs: List<String>? = null

  private fun run(healthSwitchOn: Boolean, question: String = "How did I sleep?") = AskRun(
    FakeHub.ai(foreground = true) { requests += it; hub(requests.size) },
    {}, { cap }, { listOf("sms.app" to "Messages") },
    { _, pkgs -> foundPkgs = pkgs; listOf(AskItem("Messages", "Bank", at("2026-11-10T12:00"), null, "You paid 500")) },
    { emptyList() },
    { from, to -> HealthForAsk.context(healthSwitchOn, health, meds, from, to, now, zone) },
    { now }, zone,
  ).run(question)

  @Test fun withTheSwitchOffNoRequestCarriesHealth() {
    val r = run(false)
    assertEquals("You slept well.", r.answer)
    assertEquals(2, requests.size)
    for (req in requests) for (canary in listOf("48213", "401 min", "CANARY", "steps", "Health from", "never diagnose")) assertFalse("$canary in $req", req.contains(canary))
  }

  @Test fun withTheSwitchOnOnlyTheAnswerRequestCarriesTheDailyNumbers() {
    assertEquals("You slept well.", run(true).answer)
    assertEquals(2, requests.size)
    assertFalse(requests[0].contains("48213"))   // the plan never sees health
    assertTrue(requests[1].contains("2026-11-10: steps 48213, sleep 401 min"))
    assertTrue(requests[1].contains("never diagnose"))
    for (canary in listOf("CANARY-MEDICINE", "CANARY-DOSE")) for (req in requests) assertFalse(canary, req.contains(canary))
  }

  @Test fun aPackageThePlanMadeUpIsDropped() {
    run(false)
    assertEquals(listOf("sms.app"), foundPkgs)
  }

  @Test fun theDailyLimitSendsNothing() {
    cap = true
    val r = run(true)
    assertEquals(AiRun.CAP_REACHED, r.error)
    assertNull(r.answer)
    assertTrue(requests.isEmpty())
  }

  @Test fun aHubThatIsNotReadyAnswersInPlainWordsAndSendsNoHealth() {
    for ((kind, copy) in listOf(Kinds.HUB_MISSING to HubCopy.MISSING, Kinds.NOT_ALLOWED to HubCopy.NOT_ALLOWED, Kinds.NO_KEY to HubCopy.NO_KEY, Kinds.TIMEOUT to "The AI took too long to answer. Try again.")) {
      requests.clear()
      hub = { FakeHub.fail(kind) }
      val r = run(true)
      assertEquals(kind, copy, r.error)
      assertNull(r.answer)
      assertEquals(kind, 1, requests.size)   // stops at the plan: the answer request, which would carry health, is never built
      assertFalse(requests.single().contains("48213"))
    }
  }

  @Test fun aBroadQuestionSendsOnlyTheNewestEntriesThatFitAndSaysHowManyWereLeftOut() {
    val many = (1..300).map { AskItem("Messages", "Bank", at("2026-11-10T12:00") - it * 60_000L, null, "#$it# " + "x".repeat(500)) }
    val sent = mutableListOf<String>()
    val reply = AskRun(
      FakeHub.ai(foreground = true) { sent += it; if (sent.size == 1) FakeHub.reply("""{"from":"2026-11-01","to":"2026-11-14","apps":["sms.app"],"money":false}""") else FakeHub.reply("ok") },
      {}, { false }, { listOf("sms.app" to "Messages") },
      { _, _ -> many }, { emptyList() }, { _, _ -> null }, { now }, zone,
    ).run("Summarise everything")
    assertEquals("ok", reply.answer)
    assertTrue("answer request ${sent[1].length} chars", sent[1].length < 20_000)   // 300 entries of 500 characters would be over 150,000
    assertTrue(reply.items in 1 until 300)
    assertTrue(sent[1].contains("older left out"))
    assertTrue(sent[1].contains("#1#"))       // the newest is kept
    assertFalse(sent[1].contains("#300#"))    // the oldest is left out
  }

  // ---- P5: the plan's words and sender narrow the saved items before the newest that fit are taken

  private class Saved(val app: String, val name: String?, val sender: String, val at: Long, val text: String) {
    val search = SearchText.normalize("$sender $text")
    fun item() = AskItem(app, name ?: sender, at, null, text)
  }

  // What SQLite's LIKE ? ESCAPE '\' does with a "%term%" pattern: a substring match, ASCII letters in any case.
  private fun like(value: String, pattern: String): Boolean {
    val term = pattern.removePrefix("%").removeSuffix("%").replace("\\%", "%").replace("\\_", "_").replace("\\\\", "\\")
    return value.lowercase(java.util.Locale.ROOT).contains(term.lowercase(java.util.Locale.ROOT))
  }

  // Mirrors SqlItemStore.askItems: the never-send filter has already run (these are what it let through), then every word and every sender term is ANDed on, newest first.
  private fun askItems(saved: List<Saved>, plan: AskPlan): List<AskItem> =
    saved.filter { s -> Ask.wordTerms(plan).all { like(s.search, it) } && Ask.senderTerms(plan).all { like("${s.name.orEmpty()} ${s.sender}", it) } }
      .sortedByDescending { it.at }.map { it.item() }

  private val saved = listOf(
    Saved("Messages", "Landlord", "+923001234567", at("2026-11-03T09:00"), "\u06A9\u0631\u0627\u06CC\u06C1 \u062C\u0645\u0639\u06C1 \u062A\u06A9 \u0628\u06BE\u06CC\u062C \u062F\u06CC\u06BA"),
    Saved("Messages", null, "HBL", at("2026-11-12T09:00"), "PKR 500 charged at Imtiaz"),
    Saved("Gmail", "Ali Khan", "ali@example.com", at("2026-11-13T09:00"), "Lunch on Friday?"),
  ) + (1..300).map { Saved("Messages", null, "PROMO", at("2026-11-13T10:00") + it * 1_000L, "Sale #$it " + "x".repeat(200)) }

  private fun ask(planJson: String): Pair<AskReply, List<String>> {
    val sent = mutableListOf<String>()
    val reply = AskRun(
      FakeHub.ai(foreground = true) { sent += it; if (sent.size == 1) FakeHub.reply(planJson) else FakeHub.reply("ok") },
      {}, { false }, { listOf("sms.app" to "Messages") },
      { plan, _ -> askItems(saved, plan) }, { emptyList() }, { _, _ -> null }, { now }, zone,
    ).run("What did the landlord say about the rent?")
    return reply to sent.map(FakeHub::user)
  }

  @Test fun urduWordsFindAnOldMessageThatTheNewestWouldHavePushedOut() {
    // The model wrote Arabic kaf and yeh; Inflow saved Urdu ones. Without the words, 300 newer promotions fill the budget.
    val (reply, sent) = ask("""{"from":"2026-11-01","to":"2026-11-14","apps":[],"money":false,"words":"\u0643\u0631\u0627\u064A\u06C1","sender":null}""")
    assertEquals(1, reply.items)
    assertTrue(sent[1].contains("\u06A9\u0631\u0627\u06CC\u06C1"))
    assertFalse(sent[1].contains("Sale #"))
    assertTrue(sent[1].contains("Messages (1)"))
    val (broad, broadSent) = ask("""{"from":"2026-11-01","to":"2026-11-14","apps":[],"money":false}""")
    assertFalse("the old way loses it", broadSent[1].contains("\u06A9\u0631\u0627\u06CC\u06C1"))
    assertTrue(broad.items > 1)
  }

  @Test fun aSenderNarrowsToTheirMessagesByNameOrNumber() {
    val (byName, sentByName) = ask("""{"from":"2026-11-01","to":"2026-11-14","apps":[],"money":false,"words":null,"sender":"ali"}""")
    assertEquals(1, byName.items)
    assertTrue(sentByName[1].contains("Lunch on Friday?") && !sentByName[1].contains("Imtiaz"))
    val (byNumber, sentByNumber) = ask("""{"from":"2026-11-01","to":"2026-11-14","apps":[],"money":false,"sender":"+92 300 1234567"}""")
    assertEquals(1, byNumber.items)
    assertTrue(sentByNumber[1].contains("Landlord"))
    val (both, sentBoth) = ask("""{"from":"2026-11-01","to":"2026-11-14","apps":[],"money":false,"words":"friday lunch","sender":"Ali Khan"}""")
    assertEquals(1, both.items)
    assertTrue(sentBoth[1].contains("Lunch on Friday?"))
  }

  @Test fun wordsThatMatchNothingFallBackToTheNewestAndTheAnswerIsTold() {
    val (reply, sent) = ask("""{"from":"2026-11-01","to":"2026-11-14","apps":[],"money":false,"words":"electricity","sender":null}""")
    assertTrue(reply.items > 1)
    assertTrue(sent[1].contains("none had the words or sender searched for"))
    assertTrue(sent[1].contains("Sale #300"))
  }

  @Test fun thePlanNeverSeesTheWordsItIsAskedToFindAndTheAnswerOnlyWhatMatched() {
    val (_, sent) = ask("""{"from":"2026-11-01","to":"2026-11-14","apps":[],"money":false,"words":"Imtiaz"}""")
    assertFalse("the plan request carries no saved item", sent[0].contains("Imtiaz") || sent[0].contains("PKR 500"))
    assertTrue(sent[1].contains("PKR 500 charged at Imtiaz") && !sent[1].contains("Lunch"))
  }

  // The never-send rules are SQL that cannot run here: this pins that the words and sender are only ever ANDed after them, never ORed around them.
  @Test fun theNeverSendFilterStaysFirstAndTheWordsOnlyNarrow() {
    val store = java.io.File("src/main/java/expo/modules/inflowcore/android/SqlItemStore.kt").also { assertTrue("from ${java.io.File(".").absoluteFile}", it.isFile) }.readText()
    val ask = store.substringAfter("fun askItems(").substringBefore("\n  }\n")
    assertTrue(ask.contains("val where = StringBuilder(\"i.posted_at BETWEEN ? AND ? AND i.posted_at >= ? AND \$NEVER_SEND_FILTER\")"))
    assertTrue(ask.contains("where.append(\" AND \$ASK_WORD\")") && ask.contains("where.append(\" AND \$ASK_SENDER\")"))
    assertFalse(ask.contains("queueFilter") || ask.contains(" OR "))
    assertTrue(ask.indexOf("NEVER_SEND_FILTER") < ask.indexOf("ASK_WORD"))
    assertTrue("the limit is the last argument", ask.substringAfter("args += term").substringAfter("args += term").contains("args += limit.toLong()"))
    for (c in listOf("internal const val ASK_WORD = \"i.search LIKE ? ESCAPE '\\\\'\"", "internal const val ASK_SENDER = \"(COALESCE(n.name, '') || ' ' || COALESCE(i.sender, '')) LIKE ? ESCAPE '\\\\'\"")) {
      assertTrue(c, store.contains(c))
    }
    assertTrue(store.contains("internal val NEVER_SEND_FILTER = \"i.otp_expires_at IS NULL AND \$SMS_OR_EMAIL AND \$SENDABLE\""))
    val runner = java.io.File("src/main/java/expo/modules/inflowcore/android/AiRunner.kt").readText()
    assertTrue(runner.contains("store.askItems(plan.from, plan.to, pkgs, store.enabledSince() ?: Long.MAX_VALUE, Ask.MAX_ITEMS, Ask.wordTerms(plan), Ask.senderTerms(plan))"))
  }
}
