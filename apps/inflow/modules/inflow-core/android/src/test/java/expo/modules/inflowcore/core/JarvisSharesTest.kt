package expo.modules.inflowcore.core

import java.io.File
import java.time.ZoneId
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.long
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** What Inflow answers Jarvis, against the file AI hub's test reads too: packages/autopilot-contract/fixtures/jarvis.json. */
class JarvisSharesTest {
  private val file = Json.parseToJsonElement(File("../../../../../packages/autopilot-contract/fixtures/jarvis.json").readText()).jsonObject
  private val zone = ZoneId.of("Asia/Karachi")

  private fun share(path: String) = file.getValue(path).jsonObject
  private fun JsonObject.str(k: String) = getValue(k).jsonPrimitive.contentOrNull
  private fun JsonObject.num(k: String) = getValue(k).jsonPrimitive.long
  private fun JsonObject.list(k: String) = getValue(k).jsonArray.map { it.jsonObject }

  /** A row as the fixture writes it: numbers as Long, whatever whole type the cursor got. */
  private fun plain(row: Array<Any?>) = row.map { if (it is Int) it.toLong() else it }
  private fun rows(path: String) = share(path).getValue("example").jsonObject.list("rows").map { r ->
    share(path).getValue("columns").jsonArray.map { c ->
      val v = r.getValue(c.jsonPrimitive.content) as JsonPrimitive
      if (v is JsonNull) null else if (v.isString) v.content else v.long
    }
  }

  @Test fun theColumnsPathsCapsAndCategoriesAreTheContracts() {
    for ((path, columns, max) in listOf(Triple(JarvisShares.MONEY_PATH, JarvisShares.MONEY_COLUMNS, JarvisShares.MONEY_MAX), Triple(JarvisShares.COMING_PATH, JarvisShares.COMING_COLUMNS, JarvisShares.COMING_MAX))) {
      assertEquals(share(path).getValue("columns").jsonArray.map { it.jsonPrimitive.content }, columns.toList())
      assertEquals(path, share(path).str("path"))
      assertEquals(share(path).getValue("maxRows").jsonPrimitive.int, max)
    }
    val names = share(JarvisShares.MONEY_PATH).getValue("categories").jsonObject
    assertEquals(names.getValue("out").jsonArray.map { it.jsonPrimitive.content }, Categories.OUT)
    assertEquals(names.getValue("in").jsonArray.map { it.jsonPrimitive.content }, Categories.IN)
  }

  private fun txn(id: Long, direction: Direction, minor: Long, currency: String, category: String?, at: Long, own: Boolean = false) =
    Txn(id, direction, minor, currency, "Bank 1111", "Someone", null, at, own, false, null, setOf(Channel.SMS), category)

  @Test fun theMoneyExampleComesOutRowForRow() {
    val example = share(JarvisShares.MONEY_PATH).getValue("example").jsonObject
    val payments = example.list("payments").filter { it.num("at") >= example.num("from") && it.num("at") < example.num("to") }
    val txns = payments.mapIndexed { i, p -> txn(i + 1L, if (p.str("direction") == "in") Direction.IN else Direction.OUT, p.num("amount_minor"), p.str("currency")!!, p.str("category"), p.num("at"), p.getValue("own").jsonPrimitive.booleanOrNull!!) }
    val sendable = txns.filterIndexed { i, t -> !t.own && payments[i].getValue("kept_from_ai").jsonPrimitive.booleanOrNull == false }.map { it.id }.toSet()
    assertEquals(rows(JarvisShares.MONEY_PATH), JarvisShares.moneyRows(txns, sendable).map(::plain))
  }

  @Test fun nothingFoundIsARowThatSaysInflowLooked() {
    assertEquals(listOf(listOf("looked", null, null, null, 0L, 0L, 0L, null)), JarvisShares.moneyRows(emptyList(), emptySet()).map(::plain))
    assertEquals(listOf(listOf("looked", 0L, null, null, 0L, 0L, 0L)), JarvisShares.comingRows(emptyList(), emptySet(), emptyList(), 1, 2, zone).map(::plain))
  }

  @Test fun aListThatIsTooLongIsNoAnswerBecauseACutOneGivesAWrongSum() {
    val txns = (1L..200L).map { txn(it, Direction.OUT, 100, "PKR", "Category $it", it) }
    assertEquals(emptyList<Any>(), JarvisShares.moneyRows(txns, emptySet()))
    assertEquals(200, JarvisShares.moneyRows(txns.drop(1), emptySet()).size)
  }

  // Unknown means kept: a payment saved between the two reads is not in the sendable set.
  @Test fun aTotalSaysWhenItHoldsAPaymentThatIsKeptFromTheAi() {
    val txns = listOf(txn(1, Direction.OUT, 100, "PKR", "Rent", 1), txn(2, Direction.OUT, 200, "PKR", "Rent", 2), txn(3, Direction.OUT, 300, "USD", "Rent", 3), txn(4, Direction.OUT, 400, "PKR", "Fuel", 4, own = true))
    fun flags(vararg sendable: Long) = JarvisShares.moneyRows(txns, sendable.toSet()).drop(1).map { it[2] to it[6] }
    assertEquals(listOf("PKR" to 0, "USD" to 0), flags(1, 2, 3))
    assertEquals(listOf("PKR" to 1, "USD" to 0), flags(1, 3))
    assertEquals(listOf("PKR" to 1, "USD" to 1), flags())
  }

  private fun suggestion(id: Long, kind: SuggestionKind, dueAt: Long?, state: SuggestionState = SuggestionState.WAITING, expiresAt: Long = Long.MAX_VALUE, item: Long = 1_000 + id) =
    Suggestion(id, kind, "x", item, dueAt, "k$id", state, 1, 1, expiresAt)

  private fun things(): Pair<List<Suggestion>, List<JarvisTodo>> {
    val all = share(JarvisShares.COMING_PATH).getValue("example").jsonObject.list("things")
    return all.filter { it.str("kind") != "todo" }.mapIndexed { i, t -> suggestion(i + 1L, if (t.str("kind") == "bill") SuggestionKind.BILL else SuggestionKind.EVENT, t.num("due_at")) } to
      all.filter { it.str("kind") == "todo" }.mapIndexed { i, t -> JarvisTodo(i + 1L, t.str("title")!!, t.num("due_at"), if (t.num("from_message") == 1L) 1L else 0L) }
  }

  @Test fun theComingUpExampleComesOutRowForRow() {
    val example = share(JarvisShares.COMING_PATH).getValue("example").jsonObject
    val (due, todos) = things()
    assertEquals(rows(JarvisShares.COMING_PATH), JarvisShares.comingRows(due, due.filter { it.kind == SuggestionKind.BILL }.map { it.id }.toSet(), todos, example.num("from"), example.num("to"), zone).map(::plain))
  }

  @Test fun onlyBillsMeetingsAndTodosAtMostFiftyWithHowManyThereAre() {
    val others = listOf(suggestion(1, SuggestionKind.REPLY, 5), suggestion(2, SuggestionKind.MONEY, 5))
    assertEquals("a reply holds a name", 1, JarvisShares.comingRows(others, emptySet(), emptyList(), 0, 10, zone).size)
    val many = JarvisShares.comingRows(emptyList(), emptySet(), (1L..53L).map { JarvisTodo(it, "Thing $it", it, 0) }, 0, 100, zone)
    assertEquals(JarvisShares.COMING_MAX, many.size)
    assertEquals(53, many[0][1])
    assertEquals("Thing 50", many.last()[2])
  }

  // Run sets a bill's reminder and puts a meeting in the calendar, and both are then DONE: they are still coming. Paid or skipped is not.
  @Test fun aBillWithAReminderAndAMeetingInTheCalendarAreStillComing() {
    fun s(id: Long, kind: SuggestionKind, state: SuggestionState, dueAt: Long? = 50, expiresAt: Long = 100) = suggestion(id, kind, dueAt, state, expiresAt)
    fun due(vararg all: Suggestion) = JarvisShares.stillDue(all.toList(), reminded = setOf(3L, 9L), now = 10).map { it.id }
    assertEquals(listOf(1L, 2L), due(s(1, SuggestionKind.BILL, SuggestionState.WAITING), s(2, SuggestionKind.EVENT, SuggestionState.WAITING)))
    assertEquals("its reminder is set or rang", listOf(3L), due(s(3, SuggestionKind.BILL, SuggestionState.DONE)))
    assertEquals("marked as paid, or paid by Deputy", emptyList<Long>(), due(s(4, SuggestionKind.BILL, SuggestionState.DONE)))
    assertEquals("Deputy has it and has not said that it is paid", listOf(5L), due(s(5, SuggestionKind.BILL, SuggestionState.STARTED)))
    assertEquals("in the calendar", listOf(6L), due(s(6, SuggestionKind.EVENT, SuggestionState.DONE)))
    for (state in listOf(SuggestionState.SKIPPED, SuggestionState.EXPIRED)) for (kind in SuggestionKind.values()) assertEquals("$state $kind", emptyList<Long>(), due(s(9, kind, state)))
    assertEquals("a meeting that is over, and a day that nobody knows", emptyList<Long>(), due(s(7, SuggestionKind.EVENT, SuggestionState.DONE, expiresAt = 10), s(3, SuggestionKind.BILL, SuggestionState.DONE, dueAt = null)))
  }

  // Nothing closes a bill after its reminder is set, so a payment of its amount is looked for whatever its state. It is only a guess: the bill stays.
  @Test fun aBillThatWasPaidAfterItsReminderIsStillListedAndSaysSo() {
    fun bill(id: Long, minor: Long, state: SuggestionState) = suggestion(id, SuggestionKind.BILL, 50, state).copy(dedupeKey = "bill:$minor:2026-12-31")
    fun paid(id: Long, minor: Long) = txn(id, Direction.OUT, minor, "PKR", null, 40)
    val due = listOf(bill(1, 100, SuggestionState.DONE), bill(2, 200, SuggestionState.WAITING), bill(3, 300, SuggestionState.STARTED), bill(4, 400, SuggestionState.DONE), bill(5, 500, SuggestionState.WAITING))
    val ledger = listOf(paid(11, 100), paid(12, 200), paid(13, 300), paid(15, 500))
    val hit = JarvisShares.mayBePaid(due, { from, to -> ledger.filter { it.at in from until to } }, "5:15")
    assertEquals("not the one the owner answered with Not yet", setOf(1L, 2L, 3L), hit)
    assertEquals(listOf(1L, 1L, 1L, 0L, 0L), JarvisShares.comingRows(due, hit, emptyList(), 0, 100, zone).drop(1).map { plain(it)[6] })
  }

  // The AI can make a to-do and a bill or meeting of the same message. They are one thing on one day.
  @Test fun aBillOrMeetingAndTheTodoOfTheSameMessageAreListedOnce() {
    val noon = 1_798_527_600_000L   // 29 December 2026, 12:00 in Karachi
    val hour = 3_600_000L
    val lastMoment = 1_798_570_799_999L   // the end of that day: only the day is known
    fun rows(due: List<Suggestion>, todos: List<JarvisTodo>, paid: Set<Long> = emptySet()) =
      JarvisShares.comingRows(due, paid, todos, 0, Long.MAX_VALUE, zone).map(::plain).also { assertEquals(it.size - 1L, it[0][1]) }.drop(1).map { listOf(it[0], it[2], it[3], it[4], it[6]) }
    val bill = suggestion(1, SuggestionKind.BILL, noon, item = 7)
    val pay = JarvisTodo(1, "Pay the electricity", lastMoment, 7)
    assertEquals("the to-do has the words", listOf(listOf("todo", "Pay the electricity", lastMoment, 1L, 0L)), rows(listOf(bill), listOf(pay)))
    assertEquals("and keeps the bill's guess", listOf(listOf("todo", "Pay the electricity", lastMoment, 1L, 1L)), rows(listOf(bill), listOf(pay), setOf(1)))
    assertEquals("and the meeting's time", listOf(listOf("todo", "Meet Sara", noon, 0L, 0L)), rows(listOf(suggestion(1, SuggestionKind.EVENT, noon, item = 7)), listOf(JarvisTodo(1, "Meet Sara", lastMoment, 7))))
    assertEquals("a to-do is never dropped", listOf("Pay the electricity", "Send the receipt"), rows(listOf(bill), listOf(pay, JarvisTodo(2, "Send the receipt", lastMoment, 7))).map { it[1] })
    val meeting = suggestion(1, SuggestionKind.EVENT, noon + 3 * hour, item = 7)
    assertEquals("a to-do with its own time is not the meeting", listOf("Send the slides", null), rows(listOf(meeting), listOf(JarvisTodo(1, "Send the slides", noon - 2 * hour, 7))).map { it[1] })
    assertEquals("the same time is one thing", 1, rows(listOf(meeting), listOf(JarvisTodo(1, "Meet Sara", noon + 3 * hour, 7))).size)
    assertEquals("another day", 2, rows(listOf(bill), listOf(JarvisTodo(1, "Pay", lastMoment + 1, 7))).size)
    assertEquals("another message", 2, rows(listOf(bill), listOf(JarvisTodo(1, "Pay", lastMoment, 8))).size)
    assertEquals("the owner's own to-do has no message", 2, rows(listOf(suggestion(1, SuggestionKind.BILL, noon, item = 0)), listOf(JarvisTodo(1, "Pay", noon + hour, 0))).size)
    assertEquals("nothing readable in the to-do", listOf("bill"), rows(listOf(bill), listOf(JarvisTodo(1, "\n", lastMoment, 7))).map { it[0] })
  }

  @Test fun aTitleIsOneCleanLine() {
    fun title(s: String) = JarvisShares.comingRows(emptyList(), emptySet(), listOf(JarvisTodo(1, s, 5, 1)), 0, 10, zone).getOrNull(1)?.get(2)
    assertEquals("Pay the rent", title("  Pay\nthe\u202E  rent "))
    assertEquals(200, (title("a".repeat(400)) as String).length)
    assertNull("nothing readable is no to-do", title("\u200B\n"))
    assertEquals(0, JarvisShares.comingRows(emptyList(), emptySet(), listOf(JarvisTodo(1, "\n", 5, 1)), 0, 10, zone)[0][1])
  }

  @Test fun aiHubAloneAndOnlyARealRange() {
    assertTrue(JarvisShares.callerIsAiHub(arrayOf("com.haroon.aihub")))
    for (p in listOf(null, emptyArray(), arrayOf("com.haroon.pdfeditor"), arrayOf("com.haroon.aihub", "com.haroon.x"), arrayOf("com.haroon.aihubx"))) assertFalse("${p?.toList()}", JarvisShares.callerIsAiHub(p))
    assertEquals(5L to 9L, JarvisShares.range(listOf("5", "9")))
    for (bad in listOf(emptyList(), listOf("5"), listOf("5", "9", "1"), listOf("9", "5"), listOf("5", "5"), listOf("-5", "9"), listOf("5", "x"), listOf("5", ""), listOf("5", "99999999999999999"), listOf("5", "9007199254740992"), listOf("٥", "9"))) {
      assertNull("$bad", JarvisShares.range(bad))
    }
  }

  // "1" is what On was saved as before there were three choices: nobody's choice changes by itself.
  @Test fun theChoiceStartsOffAndWhoeverHadItOnKeepsTheFingerprint() {
    assertEquals("off", JarvisShares.choice(null))
    assertEquals("fingerprint", JarvisShares.choice("1"))
    assertEquals("without", JarvisShares.choice("without"))
    for (odd in listOf("", "0", "2", "on", "true", "Without", " without", "fingerprint", "off")) assertEquals(odd, "off", JarvisShares.choice(odd))
    for (choice in listOf("off", "fingerprint", "without")) assertEquals(choice, JarvisShares.choice(JarvisShares.metaFor(choice)))
    assertEquals("1", JarvisShares.metaFor("fingerprint"))
    for (off in listOf("off", "", "on", "1", "Without")) assertNull("$off takes the choice away", JarvisShares.metaFor(off))
  }

  @Test fun theQuestionBeforeTheFingerprintIsAnsweredFromTheChoiceAlone() {
    val question = share(JarvisShares.MONEY_PATH).getValue("question").jsonObject
    val columns = share(JarvisShares.MONEY_PATH).getValue("columns").jsonArray.map { it.jsonPrimitive.content }
    fun row(k: String) = columns.map { c -> (question.getValue(k).jsonObject.getValue(c) as JsonPrimitive).let { if (it is JsonNull) null else if (it.isString) it.content else it.long } }
    fun answer(meta: String?) = JarvisShares.question(question.num("from"), question.num("to"), meta)!!.map(::plain)
    assertEquals(listOf(row("without")), answer("without"))
    for (meta in listOf("1", null, "", "yes", "Without")) assertEquals("$meta", listOf(row("with_fingerprint")), answer(meta))
    for ((from, to) in listOf(0L to 2L, 1L to 2L, 1_796_065_200_000L to 1_798_743_600_000L)) assertNull("only that one question", JarvisShares.question(from, to, "without"))
  }

  @Test fun offIsOneRow() {
    assertEquals(listOf("off", null, null, null, 0L, 0L, 0L, null), plain(JarvisShares.MONEY_OFF))
    assertEquals(listOf("off", 0L, null, null, 0L, 0L, 0L), plain(JarvisShares.COMING_OFF))
  }
}
