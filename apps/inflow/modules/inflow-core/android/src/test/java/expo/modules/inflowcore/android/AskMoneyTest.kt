package expo.modules.inflowcore.android

import expo.modules.inflowcore.core.Ask
import expo.modules.inflowcore.core.AskMoney
import expo.modules.inflowcore.core.AskReply
import expo.modules.inflowcore.core.AskRun
import expo.modules.inflowcore.core.FakeHub
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** I1: a sum Ask AI shows is the Money tab's number, and nothing about a payment kept from the AI is in any request. */
class AskMoneyTest {
  private val db = SqliteDb.open()
  private val month = MadeUpMonth(db)
  private val tab = month.moneyTab()
  private val requests = mutableListOf<String>()

  @After fun close() = db.close()

  // An AI that does exactly what it is told with what it is sent: it plans as given, then adds up the money out it can see.
  private fun ask(question: String, total: String, dates: String = """"from":"2026-12-01","to":"2026-12-31"""", reply: ((String) -> String)? = null, words: String? = null, sender: String? = null, money: Boolean = true): AskReply {
    fun quoted(s: String?) = s?.let { "\"$it\"" } ?: "null"
    requests.clear()
    return AskRun(
      FakeHub.ai(foreground = true) {
        requests += it
        FakeHub.reply(if (requests.size == 1) """{$dates,"apps":[],"money":$money,"words":${quoted(words)},"sender":${quoted(sender)},"total":$total}""" else (reply ?: ::addUp)(FakeHub.user(it)))
      },
      {}, { false }, { listOf("sms.app" to "Messages") }, { p, _ -> month.messages(p) },
      { p -> month.askTxns(p.from, p.to, Ask.MAX_TXNS) }, { from, to -> month.between(from, to + 1) }, { _, _ -> null }, { month.now }, month.zone,
    ).run(question).also { nothingKeptBackWasSent() }
  }

  private fun addUp(prompt: String): String {
    val sum = Regex("\\{[^{}]*\"direction\":\"out\"[^{}]*\\}").findAll(prompt).map { Json.parseToJsonElement(it.value).jsonObject }
      .filter { it["category"]?.jsonPrimitive?.content == "Food & dining" }.sumOf { it.getValue("amount").jsonPrimitive.content.toBigDecimal() }
    return "You spent ₹$sum on food."
  }

  private fun nothingKeptBackWasSent() {
    for (r in requests) for (secret in month.keptNames + month.keptAmounts + month.keptAmounts.map { "%,.2f".format(java.util.Locale.ENGLISH, it.toDouble()) }) assertFalse(secret, r.contains(secret))
  }

  private fun category(name: String, currency: String = "PKR") = tab.categories.single { it.category == name && it.currency == currency }
  private fun out(name: String) = """{"direction":"out","categories":["$name"],"name":null,"by":null}"""

  @Test fun foodThisMonthIsTheMoneyTabsNumberInBothCurrenciesWithTheDatesAndWhatWasLeftOut() {
    val r = ask("How much did I spend on food this month?", out("Food & dining"))
    val pkr = category("Food & dining")
    val usd = category("Food & dining", "USD")
    assertEquals(
      "Money out for Food & dining, 1 to 27 December 2026: ${AskMoney.money("PKR", pkr.total)} in ${pkr.count} payments and USD 25.00 in 1 payment.\n" +
        "Not counted: 2 payments not in a category yet.\nMoves between your own accounts are not counted.",
      r.answer,
    )
    assertEquals(pkr.count + usd.count, r.txns)
    assertEquals(0, r.items)
    assertEquals("the total never goes to the AI: there is no second request", 1, requests.size)
    assertFalse(requests.single().contains("Tikka"))
  }

  @Test fun everyCategoryOfTheMonthEqualsTheMoneyTab() {
    assertTrue(tab.categories.size >= 7)
    for (c in tab.categories) assertTrue("$c", ask("How much did I spend?", out(c.category)).answer!!.contains("${AskMoney.money(c.currency, c.total)} in ${c.count} payment"))
  }

  @Test fun moneySentToPeopleCountsTheOneKeptFromTheAi() {
    val c = category("Sent to people")
    assertTrue(ask("How much did I send to people this month?", out("sent to people")).answer!!.startsWith("Money out for Sent to people, 1 to 27 December 2026: ${AskMoney.money("PKR", c.total)} in ${c.count} payments."))
    assertTrue(month.between(month.from, month.to).any { it.counterparty == "Quiet Qasim" && it.category == "Sent to people" })
  }

  @Test fun aShopInTwoSpellingsIsTheMoneyTabsRowAndASimilarNameIsNamed() {
    val row = tab.parties.single { it.name.equals("Khan Store", ignoreCase = true) }
    val other = tab.parties.single { it.name == "Khan Store Clifton" }
    val lines = ask("How much did I pay Khan Store in December?", """{"direction":"out","categories":[],"name":"khan store","by":null}""").answer!!.lines()
    assertEquals("Money out to 2 names that match khan store, 1 to 27 December 2026: ${AskMoney.money("PKR", row.moneyOut + other.moneyOut)} in 3 payments.", lines[0])
    assertEquals("Names counted: KHAN STORE: ${AskMoney.money("PKR", row.moneyOut)} in 2 payments, Khan Store Clifton: PKR 999.00 in 1 payment", lines[1])
    // The refund is money in, as on the Money tab: it is not taken off what was paid.
    assertTrue(ask("How much did I receive from Khan Store?", """{"direction":"in","categories":[],"name":"Khan Store"}""").answer!!.startsWith("Money in from Khan Store, 1 to 27 December 2026: PKR 400.00 in 1 payment."))
  }

  @Test fun everyNameCountedIsShownAndNamesAreComparedWithoutSpacesAndMarks() {
    month.pay("2026-12-14T10:00", 30_000, "Bilal Example", "Sent to people")
    month.pay("2026-12-15T10:00", 20_000, "Bilal Sample", "Sent to people")
    month.pay("2026-12-15T11:00", 7_000, "McDonald's Clifton", "Food & dining")
    month.pay("2026-12-15T12:00", 5_000, "Food Panda", "Food & dining")
    month.pay("2026-12-15T13:00", 6_000, "FOODPANDA", "Food & dining")
    month.pay("2026-12-15T14:00", 1_000, "Khalid Example", "Sent to people")
    fun to(name: String, by: String = "null") = """{"direction":"out","categories":[],"name":"$name","by":$by}"""
    val two = ask("How much did I send Bilal?", to("Bilal")).answer!!.lines()
    assertEquals("Money out to 2 names that match Bilal, 1 to 27 December 2026: PKR 500.00 in 2 payments.", two[0])
    assertEquals("Names counted: Bilal Example: PKR 300.00 in 1 payment, Bilal Sample: PKR 200.00 in 1 payment", two[1])
    assertTrue(ask("How much did I send Bilal each month?", to("Bilal", "\"month\"")).answer!!.contains("\nNames counted: Bilal Example"))
    assertTrue(ask("How much did I spend at McDonalds?", to("McDonalds")).answer!!.contains("Names counted: McDonald's Clifton: PKR 70.00 in 1 payment"))
    for (name in listOf("Foodpanda", "food panda")) assertTrue(name, ask("How much did I spend at $name?", to(name)).answer!!.startsWith("Money out to 2 names that match $name, 1 to 27 December 2026: PKR 110.00 in 2 payments."))
    assertFalse("part of a word is another name", ask("How much did I send Khal?", to("Khal")).answer!!.contains("Khalid"))
  }

  @Test fun bothWaysGivesTheMonthsOverviewWithTheNet() {
    val pkr = tab.accounts.filter { it.currency == "PKR" }
    val r = ask("What came in and went out in total?", """{"direction":"both","categories":[],"name":null,"by":null}""").answer!!
    assertTrue(r, r.contains("Money out, 1 to 27 December 2026: ${AskMoney.money("PKR", pkr.sumOf { it.moneyOut })} in "))
    assertTrue(r, r.contains("Money in, 1 to 27 December 2026: ${AskMoney.money("PKR", pkr.sumOf { it.moneyIn })} in "))
    assertTrue(r, r.contains("Net: ${AskMoney.money("PKR", pkr.sumOf { it.moneyIn - it.moneyOut })}."))
    assertTrue(r, r.contains("Net: USD -37.50."))
  }

  @Test fun aSplitByNameOrCategoryListsTheMoneyTabsRowsBiggestFirst() {
    val byName = ask("Who did I pay the most?", """{"direction":"out","categories":[],"name":null,"by":"name"}""").answer!!.lines()
    val top = tab.parties.filter { !it.own && it.moneyOut > 0 }.maxBy { it.moneyOut }
    assertEquals("${top.name}: ${AskMoney.money(top.currency, top.moneyOut)} in ${top.count} payment", byName[1])   // one payment, kept from the AI
    val byCategory = ask("What did I spend most on?", """{"direction":"out","by":"category"}""").answer!!
    for (c in tab.categories.filter { it.currency == "PKR" }) assertTrue("$c", byCategory.contains("${c.category}: ${AskMoney.money("PKR", c.total)} in ${c.count} payment"))
    assertTrue(byCategory.contains("2 payments not in a category yet."))
    assertEquals("Gone Grocer, 26 December 2026: PKR 8,765.43", ask("My biggest payment?", """{"direction":"out","by":"payment"}""").answer!!.lines()[1])
    val days = ask("How much did I spend each day?", """{"direction":"out","by":"day"}""").answer!!.lines()
    assertEquals("31 December 2026: PKR 222.00 in 1 payment", days[1])
  }

  @Test fun theEdgesOfTheMonthAreKarachiMidnight() {
    val day = """"from":"2026-12-01","to":"2026-12-01""""
    val first = month.between(month.at("2026-12-01T00:00"), month.at("2026-12-02T00:00")).filter { it.category == "Food & dining" }
    assertTrue(first.any { it.amountMinor == 11_100L } && first.none { it.amountMinor == 900_001L })
    assertTrue(ask("Food on 1 December, how much did I spend?", out("Food & dining"), day).answer!!.startsWith("Money out for Food & dining, 1 December 2026: ${AskMoney.money("PKR", first.sumOf { it.amountMinor })} in ${first.size} payment"))
  }

  @Test fun aChoiceInflowCannotCheckGetsNoNumber() {
    for ((question, total) in listOf(
      "What is my average spend?" to "\"other\"", "How much did I spend on boats?" to out("Boats"), "How much did I spend?" to """{"direction":"sideways"}""",
      "How much did I spend?" to """{"direction":"out","by":"week"}""", "How much did I send to him?" to """{"direction":"out","name":"Ali Raza"}""",
      "How much did I receive?" to """{"direction":"in","categories":["Fuel"]}""", "How much did I spend on food this month?" to "null",
    )) {
      assertEquals(total, AskMoney.CANT, ask(question, total).answer)
      assertEquals(1, requests.size)
    }
  }

  @Test fun aMoneyQuestionThePlanGaveNoTotalForIsNeverAnsweredFromPartOfThePayments() {
    for (q in listOf(
      "How much did I give Ali?", "What did I spend on snacks?", "How many times did I pay City Mart?", "What is my average bill?", "What was my smallest payment?", "How many payments did I make?", "What are my expenses?",
      "How much did dinner cost me this month?",
    )) {
      assertEquals(q, AskMoney.CANT, ask(q, "null").answer)
      assertEquals(q, 1, requests.size)
    }
  }

  /** Both directions of the rules beside each other: what must be answered here, what must be refused in the tests around it. */
  @Test fun plainQuestionsAreAnswered() {
    month.pay("2026-12-27T08:00", 50_000, "City Mart", "Groceries")
    month.sms("2026-12-27T09:00", "Your bill of PKR 14,380.00 is due on 6 January")
    month.sms("2026-12-27T09:05", "School trip: Rs 3,500 per child, due in 2 weeks")
    class Q(val question: String, val money: Boolean, val total: String, val says: String)
    fun app(question: String, total: String, starts: String) = Q(question, true, total, starts)
    fun money(question: String, reply: String) = Q(question, true, "null", reply)
    fun other(question: String, reply: String, total: String = "null") = Q(question, false, total, reply)
    val all = listOf(
      app("How much did I spend on food this month?", out("Food & dining"), "Money out for Food & dining, 1 to 27 December 2026: PKR "),
      app("How much did I send to people this month?", out("Sent to people"), "Money out for Sent to people, 1 to 27 December 2026: PKR "),
      app("What did I spend the most on?", """{"direction":"out","by":"category"}""", "Money out, 1 to 27 December 2026: PKR "),
      app("How much did I receive this month?", """{"direction":"in"}""", "Money in, 1 to 27 December 2026: PKR "),
      app("How many times did I pay City Mart?", """{"direction":"out","name":"City Mart"}""", "Money out to City Mart, 1 to 27 December 2026: PKR "),
      money("When did I last pay City Mart?", "On 27 December 2026, PKR 500.00 went to City Mart."),
      money("What was my latest payment?", "PKR 500.00 to City Mart, on 27 December at 08:00."),
      money("How much was my last electricity bill?", "The bill is Rs. 14,380, due on 6 January 2027."),
      money("Where did I pay in dollars?", "1. USD 25.00 at Tikka House\n2. USD 12.50 at Streaming Example"),
      other("How much will the school trip cost?", "It costs Rs 3,500 per child, due in 2 weeks."),
      other("What did HR say about travel expenses?", "Send the receipts by 30 December. 2 messages say so."),
      other("How many people are coming to dinner?", "6 people are coming."),
      other("Who wrote the most about the meeting?", "Sara, with 4 messages."),
      other("What bills are due this week?", "One: PKR 14,380.00, due on 6 January."),
      other("What is the total number of guests?", "There are 12 guests."),
      other("How much sleep did I get on average?", "About 6.7 hours a night.", "\"other\""),
      other("What was my highest step count?", "9,120 steps, on 12 December."),
      other("How many steps did I walk in total?", "You walked 52,300 steps in 7 days."),
      other("When is my dentist appointment?", "On 5 January 2027 at 4:30 pm."),
      other("What is the last date for the form?", "31-12-2026."),
      other("What do I have to do tomorrow?", "Two things:\n1. Call Sara\n2. Send the form"),
    )
    assertTrue(all.size >= 20)
    for (q in all) {
      val answer = ask(q.question, q.total, money = q.money, reply = { q.says }).answer!!
      if (q.total == "null" || !q.money) assertEquals(q.question, q.says, answer) else assertTrue("${q.question}: $answer", answer.startsWith(q.says))
    }
  }

  @Test fun aNumberCopiedFromTheQuestionIsNotAnAnswer() {
    assertEquals(Ask.UNCHECKED, ask("Did I pay City Mart 850?", "null", reply = { "Yes, you paid City Mart 850." }).answer)
    assertEquals(Ask.UNCHECKED, ask("When did I last visit City Mart?", "null", reply = { "You went there 14 times." }).answer)
    assertTrue(Ask.UNCHECKED.startsWith("Inflow can't work that out"))
  }

  @Test fun aPlanThatNarrowsByWordsAloneGetsNoTotalOfTheWholeMonth() {
    val total = """{"direction":"out","categories":[],"name":null,"by":null}"""
    assertEquals(AskMoney.CANT, ask("How much did I spend on snacks?", total, words = "snacks").answer)
    assertEquals(AskMoney.CANT, ask("How much did I spend with the bank?", total, sender = "bank").answer)
    assertTrue(ask("How much did I spend on food?", out("Food & dining"), words = "food").answer!!.startsWith("Money out for Food & dining"))
  }

  @Test fun nothingFoundSaysSo() =
    assertEquals(
      "Money out for Travel, 1 to 27 December 2026: none found.\nNot counted: 2 payments not in a category yet.\nMoves between your own accounts are not counted.",
      ask("How much did I spend on travel?", out("Travel")).answer,
    )

  // The boundary: a payment that also came as a push is kept out of the transactions and the totals of a request, but the bank's own SMS about
  // it is an SMS like any other and may be sent (the owner's rule: SMS and email are eligible).
  @Test fun aPaymentWithAPushIsNoTransactionInARequestButTheBanksSmsAboutItIsStillAMessage() {
    month.pay("2026-12-27T16:00", 333_333, "Twice Told Mart", "Groceries")
    month.alsoPushed()
    ask("Where did I shop today?", "null", reply = { "At Twice Told Mart." })
    val (messages, transactions) = FakeHub.user(requests[1]).split("\nTransactions (").also { assertEquals(2, it.size) }
    assertTrue(messages.contains("PKR 3,333.33 paid to Twice Told Mart"))
    assertFalse("the push itself", messages.contains("Push:"))
    assertFalse(transactions.contains("Twice Told Mart") || transactions.contains("3333.33"))
    assertTrue(transactions.contains("City Mart"))
  }

  @Test fun otherQuestionsKeepTodaysRequestAndAnAmountThatWasNotSentIsNotShown() {
    month.sms("2026-12-27T09:00", "Your bill of PKR 14,380.00 is due on 6 January")
    val real = ask("How much was my last electricity bill?", "null", reply = { "Your bill is Rs. 14,380, due on 6 January." })
    assertEquals("Your bill is Rs. 14,380, due on 6 January.", real.answer)
    assertEquals(2, requests.size)
    assertTrue(requests[1].contains("Tikka House") && !requests[1].contains("add up the"))
    assertEquals("a sum the AI made", Ask.UNCHECKED, ask("When did I last buy food?", "null").answer)
  }
}
