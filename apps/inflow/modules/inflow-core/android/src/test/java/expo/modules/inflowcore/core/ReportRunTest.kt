package expo.modules.inflowcore.core

import expo.modules.aihubclient.core.Kinds
import java.time.Instant
import java.time.ZoneId
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ReportRunTest {
  private val karachi = ZoneId.of("Asia/Karachi")
  private fun at(local: String) = Instant.parse("${local}Z").toEpochMilli() - 5 * 3_600_000L

  private val store = MemoryReportStore()
  private var clock = at("2025-11-16T21:30:00")   // Sunday 21:30: the week of 10-16 Nov has just ended
  private var cap = false
  private var aiOn = true
  private var offline = false
  private var slow = false
  private var failWith: String? = null
  private val bodies = mutableListOf<String>()
  private var code = 200
  private val prompts = mutableListOf<String>()
  private var spent = 0
  private val allNotified = mutableListOf<Pair<Long, String>>()
  private val notified get() = allNotified.filter { it.second.startsWith("Week") }
  private var txnId = 1L

  /** A reply valid for the period in the request: it names the period's second day. */
  private var answer: (String) -> String = { prompt -> good(Regex("to (\\d{4}-\\d{2}-\\d{2})").find(prompt)!!.groupValues[1]) }

  private fun good(date: String) = """
    {"currencies":[{"currency":"PKR","totals":{"in":0,"out":1500.5,"net":-1500.5,"count":1},
      "own":{"in":0,"out":0,"transfers":[]},
      "categories":[{"name":"Food & dining","direction":"out","amount":1500.5,"count":1,"share":100,"change":null}],
      "parties":[{"name":"KFC","in":0,"out":1500.5,"count":1}],"accounts":[{"name":"Alfalah 4321","in":0,"out":1500.5,"count":1}],
      "daily":[{"date":"$date","out":1500.5}],"largest":[{"date":"$date","name":"KFC","amount":1500.5,"category":"Food & dining"}],
      "fees":{"amount":0,"count":0},"cash":{"amount":0,"count":0}}],
     "insights":["You spent 1,500.50 on food."]}
  """.trimIndent()

  private fun post(json: String): String {
    if (offline) FakeHub.fail(Kinds.PROVIDER)
    bodies += json
    if (slow) FakeHub.fail(Kinds.TIMEOUT)
    failWith?.let { FakeHub.fail(it) }
    prompts += FakeHub.user(json)
    when (code) {
      200 -> Unit
      401 -> FakeHub.fail(Kinds.NO_KEY)
      else -> FakeHub.fail(Kinds.PROVIDER)
    }
    return FakeHub.reply(answer(prompts.last()))
  }

  private val provider = FakeHub.ai(hub = ::post)

  private fun run() = ReportRun(
    store, { if (aiOn) provider else null }, { spent++ }, { cap }, { clock }, karachi,
  ) { id, headline -> allNotified += id to headline }

  private fun addTxn(local: String, minor: Long = 150_050) {
    store.txnList += Txn(txnId++, Direction.OUT, minor, "PKR", "Alfalah 4321", "KFC", null, at(local), false, false, null, setOf(Channel.SMS), category = "Food & dining")
  }

  /** The next 30-minute run. */
  private fun ReportRun.tick() {
    clock += ReportRun.RETRY_MS
    runDue()
  }

  private val week1 = ReportSchedule.lastWeek(at("2025-11-16T21:30:00"), karachi)   // 9 Nov 21:00 .. 16 Nov 21:00

  // Last week's report waited for the AI limit; meanwhile the owner made "this week so far". When last week's report is ready at last,
  // only partials of the week it covers go: the owner's report of the new week stays.
  @Test fun aLateWeeklyKeepsTheSoFarReportOfTheWeekAfterIt() {
    addTxn("2025-11-12T12:00:00")
    addTxn("2025-11-17T12:00:00")
    cap = true
    run().runDue()
    assertEquals(ReportRun.CAP_WAIT, store.row(week1)!!.message)
    clock = at("2025-11-17T18:00:00")
    cap = false
    val soFar = ReportSchedule.weekSoFar(clock, karachi)
    run().make(soFar, manual = true)
    run().runDue()
    assertNull(store.row(week1)!!.message)
    assertEquals(listOf(soFar.start), store.rows.filter { it.partial }.map { it.periodStart })
  }

  // The owner flies from Karachi to London after the week's report: in London the same week ends five hours later, and it is not
  // made or announced again.
  @Test fun aWeekAlreadyReportedIsNotReportedAgainAfterATimeZoneChange() {
    addTxn("2025-11-12T12:00:00")
    run().runDue()
    assertEquals(1, notified.size)
    clock = at("2025-11-17T02:30:00")   // 16 Nov 21:30 in London
    val london = ZoneId.of("Europe/London")
    val inLondon = ReportSchedule.lastWeek(clock, london)
    assertTrue(inLondon.start != week1.start)
    ReportRun(store, { provider }, { spent++ }, { cap }, { clock }, london) { id, headline -> allNotified += id to headline }.runDue()
    assertNull(store.row(inLondon))
    assertEquals(1, store.rows.count { it.kind == ReportKind.WEEKLY })
    assertEquals(1, notified.size)
    // The week after is made in London as usual.
    addTxn("2025-11-20T12:00:00")
    clock = at("2025-11-24T02:30:00")
    ReportRun(store, { provider }, { spent++ }, { cap }, { clock }, london) { id, headline -> allNotified += id to headline }.runDue()
    assertEquals(2, notified.size)
  }

  // ---- Review Focus 1

  @Test fun phoneOffAcrossTwoSundaysMakesOnlyTheLastWeekOnce() {
    addTxn("2025-11-10T12:00:00")   // in the week that ended 16 Nov: never made, the phone was off
    addTxn("2025-11-18T12:00:00")   // in the week that ended 23 Nov
    clock = at("2025-11-23T21:30:00") + 45 * 60_000L   // two Sundays have passed since the last tick
    run().runDue()
    val weekly = store.rows.filter { it.kind == ReportKind.WEEKLY }
    assertEquals(1, weekly.size)
    assertEquals(at("2025-11-16T21:00:00"), weekly.single().periodStart)
    assertEquals("ready", weekly.single().status)
    assertEquals(1, prompts.size)
    // A later tick makes nothing again.
    clock += 30 * 60_000L
    run().runDue()
    clock += 30 * 60_000L
    run().runDue()
    assertEquals(1, prompts.size)
    assertEquals(1, store.rows.count { it.kind == ReportKind.WEEKLY })
    assertEquals(1, notified.size)
  }

  @Test fun theMonthlyReportIsMadeForTheLastMonthOnly() {
    addTxn("2025-10-15T12:00:00")
    clock = at("2025-12-01T00:10:00")
    run().runDue()
    val monthly = store.rows.single { it.kind == ReportKind.MONTHLY }
    assertEquals(at("2025-11-01T00:00:00"), monthly.periodStart)   // the October txn belongs to a month nobody asked for
    assertTrue(prompts.isEmpty())   // November had no transactions
  }

  // An empty month is still made (the Reports list shows it) but never tells the owner: there is nothing to read.
  @Test fun anEmptyMonthIsReadyButNotNotified() {
    clock = at("2025-12-01T00:10:00")
    run().runDue()
    assertEquals("ready", store.rows.single { it.kind == ReportKind.MONTHLY }.status)
    assertTrue(allNotified.none { it.second.startsWith("November") })
    addTxn("2025-12-10T12:00:00")
    clock = at("2026-01-01T00:10:00")
    run().runDue()
    assertEquals(1, allNotified.count { it.second.startsWith("December 2025: out PKR 1,500.50") })
  }

  // ---- Review Focus 5

  @Test fun anEmptyWeekIsReadyWithoutAnAiCall() {
    run().runDue()
    val row = store.rows.single { it.kind == ReportKind.WEEKLY }
    assertEquals("ready", row.status)
    assertEquals("Week of 10–16 Nov: no transactions", row.headline)
    assertTrue(prompts.isEmpty())
    val json = Json.parseToJsonElement(store.stored.first { it.row.kind == ReportKind.WEEKLY }.json!!).jsonObject
    assertEquals(0, json["currencies"]!!.jsonArray.size)
    assertEquals(ReportJson.NO_TXNS, json["insights"]!!.jsonArray.single().jsonPrimitive.content)
    assertEquals(0, spent)
  }

  // ---- caps and errors

  /** The week's report is there with its numbers and no notes, for this reason. */
  private fun numbersOnly(message: String, tries: Int) {
    val s = store.stored.single { it.row.kind == ReportKind.WEEKLY }
    assertEquals("ready", s.row.status)
    assertEquals("Week of 10–16 Nov: out PKR 1,500.50, top Food & dining", s.row.headline)
    assertEquals("150050", currency(s.json!!)["totals"]!!.jsonObject["out"]!!.jsonPrimitive.content)
    assertTrue(Json.parseToJsonElement(s.json!!).jsonObject["insights"]!!.jsonArray.isEmpty())
    assertEquals(message, s.row.message)
    assertEquals(tries, s.row.tries)
  }

  private fun notes() = Json.parseToJsonElement(store.stored.single { it.row.kind == ReportKind.WEEKLY }.json!!).jsonObject["insights"]!!.jsonArray.map { it.jsonPrimitive.content }

  @Test fun theCapStillGivesTheNumbersAndTheNotesComeLaterWithoutCountingATry() {
    addTxn("2025-11-10T12:00:00")
    cap = true
    run().runDue()
    numbersOnly(ReportRun.CAP_WAIT, 0)
    assertEquals(1, notified.size)
    val row = store.rows.single { it.kind == ReportKind.WEEKLY }
    assertEquals(0, row.tries)
    assertTrue(prompts.isEmpty())
    cap = false
    clock += 30 * 60_000L
    run().runDue()
    assertEquals(listOf("You spent 1,500.50 on food."), notes())
    assertNull(store.rows.single { it.kind == ReportKind.WEEKLY }.message)
    assertEquals(1, prompts.size)
    assertEquals("told once, when the numbers were there", 1, notified.size)
  }

  @Test fun aHubThatIsNotReadyStillGivesTheNumbersAndSaysWhatToDoWithoutCountingATry() {
    addTxn("2025-11-10T12:00:00")
    code = 401
    run().runDue()
    numbersOnly(HubCopy.NO_KEY, 0)
    code = 200
    run().tick()
    assertEquals(listOf("You spent 1,500.50 on food."), notes())
    assertEquals(1, notified.size)
  }

  @Test fun aNoteWithAnAmountTheAiWasNotGivenIsLeftOut() {
    addTxn("2025-11-10T12:00:00")
    addTxn("2025-11-11T12:00:00", minor = 75_000)
    store.txnList[1] = store.txnList[1].copy(category = "Groceries")
    answer = { _ -> """{"insights":["Food was 1,500.50, 67% of the total.","In all about 2,300.","Groceries were PKR 750.00."]}""" }   // 66.68% may be rounded, an amount may not
    run().runDue()
    assertEquals(listOf("Food was 1,500.50, 67% of the total.", "Groceries were PKR 750.00."), notes())
  }

  // The phone may hold reports an older version could not make: they get their numbers, quietly and without the AI.
  @Test fun aReportThatFailedBeforeGetsItsNumbers() {
    addTxn("2025-11-10T12:00:00")
    clock = at("2025-12-20T12:00:00")
    store.save(week1, "failed", "Couldn't make this report.", 3, null, null, 1)
    run().runDue()
    val s = store.stored.single { it.row.periodStart == week1.start && it.row.kind == ReportKind.WEEKLY }
    assertEquals("ready", s.row.status)
    assertEquals("The AI has not written its notes yet. Tap Try again.", s.row.message)
    assertEquals("150050", currency(s.json!!)["totals"]!!.jsonObject["out"]!!.jsonPrimitive.content)
    assertTrue(allNotified.none { it.first == s.row.id })
    run().make(week1, manual = true)   // Try again
    assertEquals(null to listOf("You spent 1,500.50 on food."), store.row(week1)!!.message to Json.parseToJsonElement(s.json!!).jsonObject["insights"]!!.jsonArray.map { it.jsonPrimitive.content })
  }

  @Test fun triesByItselfAreAtLeastHalfAnHourApartAndTryAgainIsAtOnce() {
    addTxn("2025-11-10T12:00:00")
    slow = true
    run().runDue()
    clock += 29 * 60_000L   // Home opened again and again
    repeat(3) { run().runDue() }
    assertEquals(1, bodies.size)
    numbersOnly("The AI took too long to answer. Inflow will try again later.", 1)
    clock += 60_000L
    run().runDue()
    assertEquals(2, bodies.size)
    run().make(week1, manual = true)
    assertEquals(3, bodies.size)
  }

  @Test fun eachReasonHasItsOwnWords() {
    addTxn("2025-11-10T12:00:00")
    for ((kind, words, tries) in listOf(
      Triple(Kinds.DROPPED, "The connection was lost before the AI answered. Inflow will try again later.", 1),
      Triple(Kinds.TIMEOUT, "The AI took too long to answer. Inflow will try again later.", 1),
      Triple(Kinds.BUSY, "AI hub is busy. Inflow will try again later.", 1),
      Triple(Kinds.NO_KEY, "Add a key in AI hub.", 0), Triple(Kinds.NOT_ALLOWED, "Allow Inflow in AI hub.", 0),
    )) {
      failWith = kind
      run().make(week1, manual = true)
      numbersOnly(words, tries)
    }
  }

  @Test fun aTimeoutCountsATryAndAfterThreeTheOwnerIsAsked() {
    addTxn("2025-11-10T12:00:00")
    slow = true
    val r = run()
    r.runDue()
    numbersOnly("The AI took too long to answer. Inflow will try again later.", 1)
    repeat(3) { r.tick() }
    numbersOnly("The AI took too long to answer. Tap Try again.", 3)
    assertEquals(3, bodies.size)
    assertEquals(1, notified.size)
  }

  @Test fun aServerErrorCountsATry() {
    addTxn("2025-11-10T12:00:00")
    code = 503
    val r = run()
    repeat(3) { r.tick() }
    numbersOnly("AI hub couldn't finish the request. Tap Try again.", 3)
  }

  @Test fun aCrashInTheAiCallStillLeavesTheNewReportsNumbers() {
    addTxn("2025-11-10T12:00:00")
    addTxn("2025-11-17T12:00:00")
    clock = at("2025-11-12T12:00:00")
    run().make(ReportSchedule.weekSoFar(clock, karachi), manual = true)
    clock = at("2025-11-19T12:00:00")
    answer = { _ -> throw IllegalStateException("boom") }
    try { run().make(ReportSchedule.weekSoFar(clock, karachi), manual = true) } catch (e: IllegalStateException) {}
    val row = store.rows.single { it.partial }
    assertEquals(listOf(ReportSchedule.weekSoFar(clock, karachi).start, "ready", ReportRun.NO_NOTES), listOf(row.periodStart, row.status, row.message))
  }

  @Test fun reportsAskForAtMost8000Tokens() {
    addTxn("2025-11-10T12:00:00")
    run().runDue()
    assertTrue(bodies.first().contains("\"maxTokens\":8000"))
  }

  @Test fun makingAPartialDeletesTheOlderPartials() {
    addTxn("2025-11-10T12:00:00")
    addTxn("2025-11-17T12:00:00")
    clock = at("2025-11-12T12:00:00")
    run().make(ReportSchedule.weekSoFar(clock, karachi), manual = true)
    clock = at("2025-11-19T12:00:00")
    run().make(ReportSchedule.weekSoFar(clock, karachi), manual = true)
    val partials = store.rows.filter { it.partial }
    assertEquals(1, partials.size)
    assertEquals(ReportSchedule.weekSoFar(clock, karachi).start, partials.single().periodStart)
  }

  @Test fun afterThreeBadRepliesAFourthTickMakesNoCall() {
    addTxn("2025-11-10T12:00:00")
    answer = { _ -> "I am sorry, I cannot do that." }
    val r = run()
    r.runDue()
    numbersOnly(ReportRun.NO_NOTES, 1)
    r.tick()
    numbersOnly(ReportRun.NO_NOTES, 2)
    r.tick()
    numbersOnly("The AI has not written its notes yet. Tap Try again.", 3)
    assertEquals(3, prompts.size)
    r.tick()
    assertEquals(3, prompts.size)
    assertEquals(1, notified.size)
    assertEquals(3, spent)   // every reply cost money, good or not
  }

  @Test fun tryAgainStartsTheTriesOver() {
    addTxn("2025-11-10T12:00:00")
    answer = { _ -> "nope" }
    val r = run()
    repeat(3) { r.tick() }
    assertEquals(3, store.rows.single { it.kind == ReportKind.WEEKLY }.tries)
    notified.size.let { assertEquals(1, it) }
    answer = { prompt -> good(Regex("to (\\d{4}-\\d{2}-\\d{2})").find(prompt)!!.groupValues[1]) }
    r.make(week1, manual = true)
    val row = store.rows.single { it.kind == ReportKind.WEEKLY }
    assertEquals("ready", row.status)
    assertEquals(0, row.tries)
    assertNull(row.message)
    assertEquals(1, notified.size)   // a manual one never notifies
  }

  // P26: the model only sees figures, so a busy week is one ordinary request, not a failure.
  @Test fun manyTransactionsStillMakeOneReport() {
    repeat(1_001) { addTxn("2025-11-10T12:00:00", minor = 100) }
    run().runDue()
    val s = store.stored.first { it.row.kind == ReportKind.WEEKLY }
    assertEquals("ready", s.row.status)
    assertEquals(1, prompts.size)
    assertTrue(prompts.single().length < 4_000)
    assertEquals("1001", currency(s.json!!)["totals"]!!.jsonObject["count"]!!.jsonPrimitive.content)
  }

  @Test fun aiOffMakesANumbersOnlyReportOnScheduleWithoutACall() {
    addTxn("2025-11-10T12:00:00")
    aiOn = false
    run().runDue()
    val s = store.stored.first { it.row.kind == ReportKind.WEEKLY }
    assertEquals("ready", s.row.status)
    assertEquals("Week of 10–16 Nov: out PKR 1,500.50, top Food & dining", s.row.headline)
    assertEquals("150050", currency(s.json!!)["totals"]!!.jsonObject["out"]!!.jsonPrimitive.content)
    assertTrue(Json.parseToJsonElement(s.json!!).jsonObject["insights"]!!.jsonArray.isEmpty())
    assertTrue(bodies.isEmpty())
    assertEquals(0, spent)
    assertEquals(1, notified.size)   // on schedule it tells the owner like any report
    // A tick later makes nothing again; by hand it works too, still with no call.
    run().runDue()
    assertEquals(1, notified.size)
    run().make(week1, manual = true)
    assertTrue(bodies.isEmpty())
  }

  // P26: a reply that makes up its own numbers keeps only its sentences; every stored number is the ledger's.
  @Test fun aLyingReplyKeepsOnlyItsSentences() {
    addTxn("2025-11-10T12:00:00")
    addTxn("2025-11-11T12:00:00", minor = 49_950)
    answer = { _ ->
      """{"currencies":[{"currency":"PKR","totals":{"in":99999,"out":1,"net":99998,"count":42},"own":{"in":0,"out":0,"transfers":[]},
        "categories":[{"name":"Travel","direction":"out","amount":1,"count":1,"share":100,"change":-99}],"parties":[{"name":"Casino","in":0,"out":1,"count":1}],
        "accounts":[],"daily":[],"largest":[],"fees":{"amount":5,"count":1},"cash":{"amount":0,"count":0}}],
        "insights":["You spent most on food this week."]}"""
    }
    run().runDue()
    val s = store.stored.first { it.row.kind == ReportKind.WEEKLY }
    val c = currency(s.json!!)
    assertEquals("200000", c["totals"]!!.jsonObject["out"]!!.jsonPrimitive.content)
    assertEquals("0", c["totals"]!!.jsonObject["in"]!!.jsonPrimitive.content)
    assertEquals("2", c["totals"]!!.jsonObject["count"]!!.jsonPrimitive.content)
    assertEquals(listOf("Food & dining"), c["categories"]!!.jsonArray.map { it.jsonObject["name"]!!.jsonPrimitive.content })
    assertEquals(listOf("KFC"), c["parties"]!!.jsonArray.map { it.jsonObject["name"]!!.jsonPrimitive.content })
    assertEquals("0", c["fees"]!!.jsonObject["amount"]!!.jsonPrimitive.content)
    assertFalse(s.json!!.contains("Casino") || s.json!!.contains("Travel"))
    assertEquals(listOf("You spent most on food this week."), Json.parseToJsonElement(s.json!!).jsonObject["insights"]!!.jsonArray.map { it.jsonPrimitive.content })
    assertEquals("Week of 10–16 Nov: out PKR 2,000.00, top Food & dining", s.row.headline)
  }

  private fun currency(json: String) = Json.parseToJsonElement(json).jsonObject["currencies"]!!.jsonArray.single().jsonObject

  // ---- ready: partial, notify, prune

  @Test fun aReadyWeeklyDeletesThePartialAndNotifiesOnce() {
    addTxn("2025-11-10T12:00:00")
    addTxn("2025-11-17T12:00:00")
    clock = at("2025-11-19T12:00:00")
    val partial = ReportSchedule.weekSoFar(clock, karachi)
    run().make(partial, manual = true)
    assertEquals(1, store.rows.count { it.partial })
    assertTrue(notified.isEmpty())
    // The week ends; the next tick makes the real report, drops the partial and tells the owner once.
    clock = at("2025-11-23T21:05:00")
    run().runDue()
    assertEquals(0, store.rows.count { it.partial })
    assertEquals(1, notified.size)
    assertTrue(notified.single().second.startsWith("Week of 17–23 Nov: out PKR 1,500.50"))
    clock += 30 * 60_000L
    run().runDue()
    assertEquals(1, notified.size)
  }

  @Test fun aPartialNeverNotifiesAndSendsNoPreviousReport() {
    addTxn("2025-11-10T12:00:00")
    run().runDue()   // week 1 ready: a previous report now exists
    allNotified.clear()
    prompts.clear()
    clock = at("2025-11-19T12:00:00")
    addTxn("2025-11-18T12:00:00")
    run().make(ReportSchedule.weekSoFar(clock, karachi), manual = false)
    assertTrue(notified.isEmpty())
    assertTrue(prompts.single().contains("\"change\":null"))   // a partial compares with nothing
  }

  @Test fun theNextWeekGetsThePreviousOne() {
    addTxn("2025-11-10T12:00:00")
    addTxn("2025-11-18T12:00:00")
    run().runDue()
    clock = at("2025-11-23T21:30:00")
    run().runDue()
    assertEquals(2, prompts.size)
    assertTrue(prompts[0].contains("\"change\":null"))
    assertTrue(prompts[1].contains("\"name\":\"Food & dining\",\"direction\":\"out\",\"amount\":1500.50,\"count\":1,\"share\":100.0,\"change\":0.0"))
  }

  @Test fun theHeadlineAndJsonAreStored() {
    addTxn("2025-11-10T12:00:00")
    run().runDue()
    val s = store.stored.first { it.row.kind == ReportKind.WEEKLY }
    assertEquals("Week of 10–16 Nov: out PKR 1,500.50, top Food & dining", s.row.headline)
    assertNotNull(s.json)
    assertEquals(s.row.id, notified.single().first)
  }

  @Test fun pruneKeepsEightWeeklyAndFourMonthly() {
    val base = at("2025-01-05T21:00:00")
    val week = 7 * 86_400_000L
    repeat(10) { i -> store.save(Period(ReportKind.WEEKLY, base + i * week, base + (i + 1) * week, false), "ready", null, 0, "h$i", "{}", 1) }
    repeat(6) { i -> store.save(Period(ReportKind.MONTHLY, base + i * 30 * 86_400_000L, base + (i + 1) * 30 * 86_400_000L, false), "ready", null, 0, "m$i", "{}", 1) }
    store.save(ReportSchedule.weekSoFar(base + 20 * week, karachi), "ready", null, 0, "partial", "{}", 1)   // a partial is not counted
    store.prune()
    val weekly = store.rows.filter { it.kind == ReportKind.WEEKLY && !it.partial }
    assertEquals(8, weekly.size)
    assertEquals((2..9).map { "h$it" }.toSet(), weekly.map { it.headline }.toSet())
    assertEquals((2..5).map { "m$it" }.toSet(), store.rows.filter { it.kind == ReportKind.MONTHLY }.map { it.headline }.toSet())
    assertEquals(1, store.rows.count { it.partial })
  }

  @Test fun aRunPrunes() {
    val week = 7 * 86_400_000L
    repeat(8) { i -> store.save(Period(ReportKind.WEEKLY, week1.start - (i + 1) * week, week1.end - (i + 1) * week, false), "ready", null, 0, "old$i", "{}", 1) }
    addTxn("2025-11-10T12:00:00")
    run().runDue()
    val weekly = store.rows.filter { it.kind == ReportKind.WEEKLY }
    assertEquals(8, weekly.size)
    assertFalse(weekly.any { it.headline == "old7" })
  }
}
