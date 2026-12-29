package expo.modules.inflowcore.core

import java.io.File
import java.time.LocalDateTime
import java.time.ZoneId
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Ask AI as one chat: how long it lives, who may read it, and what of it may go to the AI again. Every name is made up. */
class AskChatTest {
  private val zone = ZoneId.of("Asia/Karachi")
  private fun at(s: String) = LocalDateTime.parse(s).atZone(zone).toInstant().toEpochMilli()
  private val now = at("2026-12-27T17:05")
  private fun reply(answer: String) = AskReply(answer, null)

  // ---- how long it lives, and who may read it

  @Test fun nothingOfTheChatCanBeReadWhileInflowIsLockedAndItIsThereAgainAfterTheFingerprint() {
    val chat = AskChat()
    assertNull("locked from the start", chat.ask("Q0"))
    chat.unlocked()
    val (id, before) = chat.ask("Q1")!!
    assertEquals(0, before.size)
    chat.locked()
    assertEquals(emptyList<AskTurn>(), chat.shown())
    assertNull(chat.ask("Q2"))
    chat.settle(id, reply("A1"))   // the AI answers while the phone is locked
    assertEquals(emptyList<AskTurn>(), chat.shown())
    chat.unlocked()
    assertEquals(listOf("Q1" to "A1"), chat.shown().map { it.question to it.reply?.answer })
  }

  @Test fun newChatForgetsEverythingAndAnAnswerStillOnItsWayIsDropped() {
    val chat = AskChat().apply { unlocked() }
    val first = chat.ask("Q1")!!.first
    chat.settle(first, reply("A1"))
    val waiting = chat.ask("Q2")!!.first
    chat.clear()
    chat.settle(waiting, reply("A2"))
    assertEquals(emptyList<AskTurn>(), chat.shown())
    val (id, before) = chat.ask("Q3")!!
    assertEquals(0, before.size)
    assertTrue("an id never comes back", id > waiting)
  }

  // A new font size or language makes Android build the screen anew: Inflow is not closed, but the fingerprint is asked again.
  @Test fun closingInflowForgetsTheChatAndAScreenBuiltAnewOnlyLocksIt() {
    val chat = AskChat().apply { unlocked() }
    chat.settle(chat.ask("Q1")!!.first, reply("A1"))
    chat.screenGone(comesBack = true)
    assertEquals(emptyList<AskTurn>(), chat.shown())
    assertNull(chat.ask("Q2"))
    chat.unlocked()
    assertEquals(listOf("Q1"), chat.shown().map { it.question })
    chat.screenGone(comesBack = false)
    chat.unlocked()
    assertEquals(emptyList<AskTurn>(), chat.shown())
  }

  @Test fun oneQuestionAtATimeAndEachSeesTheTurnsBeforeIt() {
    val chat = AskChat().apply { unlocked() }
    val a = chat.ask("Q1")!!.first
    assertNull(chat.ask("Q2"))
    chat.settle(a, AskReply(null, "failed"))
    assertEquals(listOf("Q1"), chat.ask("Q2")!!.second.map { it.question })
  }

  @Test fun theChatIsInMemoryOnly() {
    val main = File("src/main/java/expo/modules/inflowcore")
    val code = File(main, "core/AskChat.kt").readText()
    for (w in listOf("setMeta", "SharedPreferences", "File(", "Log.", "Notification", "import android")) assertFalse(w, code.contains(w))
    val users = main.walk().filter { it.extension == "kt" && Regex("AskChat|AskTurn|askChat").containsMatchIn(it.readText()) }.map { it.name }.toSortedSet()
    assertEquals(sortedSetOf("AiRunner.kt", "Ask.kt", "AskChat.kt", "AskRun.kt", "InflowCoreModule.kt"), users)
    val module = File(main, "InflowCoreModule.kt").readText()
    assertTrue("only the fingerprint opens it", Regex("""Lock\.authenticate\(activity\)\s*\n\s*if \(ok\) AiRunner\.chat\.unlocked\(\)""").containsMatchIn(module))
    assertEquals(1, Regex("""\.unlocked\(\)""").findAll(module).count())
    assertTrue("closing Inflow ends it", Regex("""OnActivityDestroys \{\s*AiRunner\.chat\.screenGone\(comesBack = appContext\.currentActivity\?\.isChangingConfigurations == true\)""").containsMatchIn(module))
    assertTrue("the answer never comes back from the call itself: it may end after a lock", Regex("""AsyncFunction\("ask"\) Coroutine \{ question: String ->\s*withContext\(Dispatchers\.IO\) \{ AiRunner\.ask\(context, question\) \}\s*Unit""").containsMatchIn(module))
  }

  // ---- what of it goes to the AI again

  private val requests = mutableListOf<String>()
  private fun user(n: Int) = FakeHub.user(requests[n])
  private var sendable: (AskSources) -> Boolean = { true }
  private var healthOn = false
  private var payments = emptyList<Txn>()
  private val health = MemoryHealthStore().apply { rows["2026-12-26"] = HealthDay("2026-12-26", 48_213, 401, 71, 57) }
  private val items = listOf(AskItem("Messages", "Example Person", at("2026-12-26T12:00"), null, "Dinner at 8, bring PKR 500", id = 11))

  private fun ask(question: String, earlier: List<AskTurn>, plan: String = """{"from":"2026-12-01","to":"2026-12-31","apps":[],"money":false}""", says: String = "At 8.", ledger: List<Txn> = emptyList(), found: List<AskItem> = items): AskReply {
    requests.clear()
    return AskRun(
      FakeHub.ai(foreground = true) { requests += it; FakeHub.reply(if (requests.size == 1) plan else says) },
      {}, { false }, { listOf("sms.app" to "Messages") }, { _, _ -> found }, { payments }, { _, _ -> ledger },
      { from, to -> HealthForAsk.context(healthOn, health, MemoryMedicineStore(), from, to, now, zone) }, { now }, zone, { sendable(it) },
    ).run(question, earlier)
  }

  private var nextId = 1L
  private fun turn(question: String, reply: AskReply) = AskTurn(nextId++, question, reply)

  /** The earlier turns in a request, as (question, answer). */
  private fun earlierIn(n: Int): List<Pair<String, String?>> = user(n).substringAfter("Earlier in this chat, oldest first:\n", "[]").substringBefore("\n").let { Json.parseToJsonElement(it).jsonArray }
    .map { e -> e.jsonObject.getValue("question").jsonPrimitive.content to e.jsonObject["answer"]?.takeIf { it !is JsonNull }?.jsonPrimitive?.content }

  @Test fun aFollowUpGoesWithTheTurnsBeforeItInBothRequests() {
    val first = ask("When is dinner?", emptyList())
    assertEquals(emptyList<Any>(), earlierIn(0) + earlierIn(1))
    ask("What should I bring?", listOf(turn("When is dinner?", first)), says = "Bring PKR 500.")
    for (n in 0..1) assertEquals(listOf("When is dinner?" to "At 8."), earlierIn(n))
    assertTrue("the plan of the first one is there, so \"and last month?\" can be understood", user(0).contains("\"from\":\"2026-12-01\""))
    assertTrue(FakeHub.user(requests[1]).contains("Question: \"What should I bring?\""))
  }

  // Privacy rule 1: a sum counts payments that are kept from the AI.
  @Test fun aSumWorkedOutOnThePhoneIsNeverSentButItsQuestionIs() {
    val ledger = listOf(Txn(1, Direction.OUT, 777_777, "PKR", "Bank 1111", "Hidden Clinic", null, at("2026-12-20T10:00"), false, false, null, emptySet(), "Health"))
    val sum = """{"from":"2026-12-01","to":"2026-12-31","apps":[],"money":true,"total":{"direction":"out","categories":["Health"],"name":null,"by":"name"}}"""
    val first = ask("How much did I spend on health?", emptyList(), sum, ledger = ledger)
    assertTrue(first.answer!!.contains("7,777.77") && first.answer!!.contains("Hidden Clinic"))
    assertNull(first.sources)
    ask("And what was it for?", listOf(turn("How much did I spend on health?", first)))
    for (r in requests) for (secret in listOf("7,777.77", "7777.77", "Hidden Clinic")) assertFalse(secret, r.contains(secret))
    for (n in 0..1) assertEquals(listOf("How much did I spend on health?" to null), earlierIn(n))
    assertTrue(user(0).contains("\"categories\":[\"Health\"]"))
  }

  // The plan for "this month" runs to its last day; the answer says "1 to 27 December", so the line under it must too.
  @Test fun theDatesUnderAnAnswerEndTodayWhenThePlanRunsPastIt() {
    fun plan(from: String, to: String, money: Boolean) = """{"from":"$from","to":"$to","apps":[],"money":$money${if (money) ""","total":{"direction":"out","categories":[],"name":null,"by":"none"}""" else ""}}"""
    for (money in listOf(true, false)) {
      assertEquals(now, ask("How much did I spend?", emptyList(), plan("2026-12-01", "2026-12-31", money)).to)
      assertEquals("days already over stay as they are", at("2026-12-11T00:00") - 1, ask("How much did I spend?", emptyList(), plan("2026-12-01", "2026-12-10", money)).to)
      assertEquals("so do days still to come", at("2027-02-01T00:00") - 1, ask("How much did I spend?", emptyList(), plan("2027-01-01", "2027-01-31", money)).to)
    }
  }

  // Privacy rule 2: what an answer was made from may have been kept back or deleted since.
  @Test fun anAnswerGoesAgainOnlyWhileEverythingItWasMadeFromMayStillBeSent() {
    val first = ask("When is dinner?", emptyList())
    assertEquals(setOf(11L), first.sources!!.items)
    val seen = mutableListOf<AskSources>()
    sendable = { seen += it; false }
    ask("What should I bring?", listOf(turn("When is dinner?", first)), found = emptyList())
    assertEquals("the answer's sources, and those of its search, which had read nothing", setOf(first.sources, AskSources.NONE), seen.toSet())
    for (n in 0..1) assertEquals(listOf("When is dinner?" to null), earlierIn(n))
    for (n in 0..1) assertFalse(user(n).substringAfter("oldest first:\n").substringBefore("\n").contains("At 8."))
  }

  /** The questions whose search is in a request. */
  private fun searchesIn(n: Int): List<String> = user(n).substringAfter("Earlier in this chat, oldest first:\n", "[]").substringBefore("\n").let { Json.parseToJsonElement(it).jsonArray }
    .filter { "search" in it.jsonObject }.map { it.jsonObject.getValue("question").jsonPrimitive.content }

  private fun message(id: Long, text: String) = listOf(AskItem("Messages", "Example Person", at("2026-12-26T12:00") + id, null, text, id = id))

  // An answer written with an earlier one in its request can repeat it, and so can the search made with it, however many turns later.
  @Test fun whatIsKeptBackLaterTakesEveryAnswerAndSearchMadeWithItOutOfTheChat() {
    val plan = """{"from":"2026-12-01","to":"2026-12-31","apps":[],"money":false,"words":"secret place"}"""
    val turns = mutableListOf<AskTurn>()
    fun next(question: String, id: Long, says: String) { turns += turn(question, ask(question, turns.toList(), plan, says, found = message(id, "m$id"))) }
    next("Q1", 11, "At the secret place.")
    next("Q2", 12, "Yes, the secret place, at 8.")
    next("Q3", 13, "Bring a coat to the secret place.")
    next("Q4", 14, "Sara is coming to the secret place too.")
    assertEquals(listOf(setOf(11L), setOf(11L, 12L), setOf(11L, 12L, 13L), setOf(11L, 12L, 13L, 14L)), turns.map { it.reply!!.sources!!.items })
    ask("Q5", turns)
    assertEquals(4, earlierIn(1).count { it.second != null })
    assertEquals(listOf("Q1", "Q2", "Q3", "Q4"), searchesIn(0))

    // The owner blocks or deletes the message of the first answer.
    sendable = { 11L !in it.items }
    ask("Q5", turns, found = emptyList())
    for (n in 0..1) {
      assertEquals(listOf("Q1", "Q2", "Q3", "Q4").map { it to null }, earlierIn(n))
      assertEquals("only the first search was made before that answer", listOf("Q1"), searchesIn(n))
      assertFalse(user(n).substringAfter("\"question\":\"Q2\"").contains("secret place"))
    }
    // Of the third one: the two before it know nothing of it.
    sendable = { 13L !in it.items }
    ask("Q5", turns, found = emptyList())
    assertEquals(listOf("Q1", "Q2"), earlierIn(1).filter { it.second != null }.map { it.first })
    assertEquals(listOf("Q1", "Q2", "Q3"), searchesIn(1))
  }

  @Test fun anEarlierTurnThatDidNotFitTheRequestIsNoSourceOfTheAnswer() {
    val old = turn("Old", AskReply("Old answer.", null, sources = AskSources(setOf(99), emptySet(), health = false, checked = false)))
    val six = (1..6).map { turn("Q$it", AskReply("A$it.", null, sources = AskSources(setOf(it.toLong()), emptySet(), health = false, checked = false))) }
    assertEquals(setOf(1L, 2, 3, 4, 5, 6, 11), ask("Now?", listOf(old) + six).sources!!.items)
  }

  @Test fun aPaymentIsFollowedByItsMessagesAndOneWithNoneIsNeverRepeated() {
    val plan = """{"from":"2026-12-01","to":"2026-12-31","apps":[],"money":true,"total":null}"""
    val t = Txn(7, Direction.OUT, 50_000, "PKR", "Bank 1111", "Example Shop", null, at("2026-12-20T10:00"), false, false, null, emptySet(), items = setOf(21, 22))
    payments = listOf(t)
    assertEquals(setOf(21L, 22L), ask("Where did I shop?", emptyList(), plan, "At Example Shop.").sources!!.payments)
    payments = listOf(t, t.copy(id = 8, items = emptySet()))
    assertNull(ask("Where did I shop?", emptyList(), plan, "At Example Shop.").sources)
  }

  // Privacy rule 3: health goes only while its switch is on, and never into a plan.
  @Test fun anAnswerThatSawHealthGoesAgainOnlyWithTheSwitchOnAndNeverIntoAPlan() {
    healthOn = true
    val first = ask("How did I walk?", emptyList(), says = "You walked 48213 steps on the 26th.")
    assertTrue(first.sources!!.health)
    val earlier = listOf(turn("How did I walk?", first))
    ask("Is that more than usual?", earlier)
    assertEquals(listOf("How did I walk?" to null), earlierIn(0))
    assertEquals(listOf("How did I walk?" to "You walked 48213 steps on the 26th."), earlierIn(1))
    healthOn = false
    ask("Is that more than usual?", earlier)
    for (r in requests) assertFalse(r.contains("48213"))
  }

  // Privacy rule 4: a name comes from the owner's own words, in this question or an earlier one, never from the AI.
  @Test fun aNameMayComeFromAnEarlierQuestionButNotFromAnAnswer() {
    val t = Txn(1, Direction.OUT, 50_000, "PKR", "Bank 1111", "Example Person", null, at("2026-12-20T10:00"), false, false, null, emptySet())
    val sum = """{"from":"2026-12-01","to":"2026-12-31","apps":[],"money":true,"total":{"direction":"out","categories":[],"name":"Example Person","by":null}}"""
    val asked = listOf(turn("What did Example Person write?", reply("Dinner at 8.")))
    assertTrue(ask("How much did I send him?", asked, sum, ledger = listOf(t)).answer!!.startsWith("Money out to Example Person"))
    val answered = listOf(turn("Who wrote yesterday?", reply("Example Person.")))
    assertEquals(AskMoney.CANT, ask("How much did I send him?", answered, sum, ledger = listOf(t)).answer)
  }

  // Privacy rule 5 (with AmountCheckTest): a number counts as known only when an answer that was itself checked said it.
  @Test fun anAmountOfAnEarlierAnswerIsKnownOnlyWhenThatAnswerWasAboutPaymentsAndChecked() {
    val money = """{"from":"2026-12-01","to":"2026-12-31","apps":[],"money":true,"total":null}"""
    val checked = ask("What did Example Person ask for?", emptyList(), money, says = "PKR 500.")
    assertTrue(checked.sources!!.checked)
    assertEquals("PKR 500, as I said.", ask("Say it again", listOf(turn("Q", checked)), money, says = "PKR 500, as I said.", found = emptyList()).answer)
    val loose = AskReply("There are 850 guests.", null, sources = AskSources(setOf(11), emptySet(), health = false, checked = false))
    assertEquals(Ask.UNCHECKED, ask("How much is that?", listOf(turn("Q", loose)), money, says = "PKR 850.", found = emptyList()).answer)
    assertNull("an answer that was not shown is not repeated", ask("How much is that?", emptyList(), money, says = "PKR 850.").sources)
  }

  @Test fun onlyTheNewestTurnsThatFitGoAndTheyTakeTheirRoomFromTheMessages() {
    val sources = AskSources(setOf(11), emptySet(), health = false, checked = false)
    val many = (1..20).map { turn("Question number $it?", AskReply("Answer $it.", null, sources = sources)) }
    ask("And now?", many)
    assertEquals((15..20).map { "Question number $it?" }, earlierIn(1).map { it.first })
    val long = (1..6).map { turn("Q$it " + "q".repeat(900), AskReply("a".repeat(5_000), null, sources = sources)) }
    val full = (1..300).map { AskItem("Messages", "Bank", now - it * 60_000L, null, "#$it# " + "x".repeat(490), id = it.toLong()) }
    ask("And now?", long, found = full)
    val history = user(1).substringAfter("oldest first:\n").substringBefore("\nMessages")
    assertTrue("${history.length}", history.length in 1..Ask.MAX_EARLIER_CHARS)
    assertEquals("the newest is kept", "Q6", earlierIn(1).last().first.take(2))
    val data = user(1).substringAfter("\nMessages")
    assertTrue("${history.length} + ${data.length}", history.length + data.length < Ask.MAX_ANSWER_CHARS + 200)
  }

  @Test fun aFailedOrEmptyAnswerIsAnErrorAndGoesNowhere() {
    val empty = ask("When is dinner?", emptyList(), says = "  ")
    assertNull(empty.answer)
    assertEquals(Ask.NO_ANSWER, empty.error)
    ask("Again?", listOf(turn("When is dinner?", empty)))
    assertEquals(listOf("When is dinner?" to null), earlierIn(1))
  }
}
