package expo.modules.inflowcore.core

import java.time.LocalDateTime
import java.time.ZoneId
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class InflowWidgetContentTest {
  private val zone = ZoneId.of("Asia/Karachi")
  private fun at(s: String) = LocalDateTime.parse(s).atZone(zone).toInstant().toEpochMilli()
  private val now = at("2026-12-25T14:00")

  private fun txn(minor: Long, at: String, direction: Direction = Direction.OUT, own: Boolean = false, currency: String = "PKR") =
    Txn(1, direction, minor, currency, "Meezan 1234", "Imtiaz Store", null, at(at), own, false, null, emptySet())

  /** Health and the other apps' lines throw: the widget must never ask for them, whatever the switches say. */
  private inner class Inputs(
    val due: List<DueThing> = emptyList(), val txns: List<Txn> = emptyList(), val todos: List<OpenTodo> = emptyList(),
  ) : BriefingInputs {
    val asked = mutableListOf<String>()
    override val healthOn = true
    override fun due() = due
    override fun txns(from: Long, to: Long): List<Txn> { asked += "txns"; return txns.filter { it.at in from until to } }
    override fun todos(before: Long): List<OpenTodo> { asked += "todos"; return todos.filter { it.dueAt < before } }
    override fun todosDue(from: Long, to: Long) = todos.count { it.dueAt in from until to }
    override fun health(): BriefingHealth = throw AssertionError("health on the widget")
    override fun others(): List<AppLine> = throw AssertionError("another app's lines on the widget")
  }

  private val full = Inputs(
    due = listOf(
      DueThing(1, SuggestionKind.EVENT, at("2026-12-25T15:00")), DueThing(2, SuggestionKind.BILL, at("2026-12-26T09:00")),
      DueThing(3, SuggestionKind.EVENT, at("2026-12-25T13:00")), DueThing(4, SuggestionKind.BILL, at("2026-12-28T09:00")), DueThing(5, SuggestionKind.BILL, at("2026-12-24T09:00")),
    ),
    txns = listOf(
      txn(300_000, "2026-12-25T10:00"), txn(125_050, "2026-12-25T12:00"), txn(999_900, "2026-12-24T23:59"),
      txn(500_000, "2026-12-25T11:00", Direction.IN), txn(700_000, "2026-12-25T11:30", own = true),
    ),
    todos = listOf(OpenTodo(2, "Call the\nbank", at("2026-12-25T18:00")), OpenTodo(1, "Renew the licence", at("2026-12-23T09:00")), OpenTodo(3, "Next week", at("2026-12-31T09:00"))),
  )
  private fun build(inputs: Inputs = full, suggestions: Int = 2, private: Boolean = true) = InflowWidgetContent.build(inputs, suggestions, private, now, zone)

  @Test fun shownItListsSpendingThenToDosThenWhatIsDue() {
    assertEquals(
      listOf("Spent today" to "PKR 4,250.50", "Renew the licence" to "Overdue", "Call the bank" to "Today", "Meeting" to "15:00", "Bill due" to "Tomorrow", "2 suggestions waiting" to ""),
      build().lines.map { it.text to it.detail },
    )
  }

  @Test fun hiddenItNeitherShowsNorReadsAnAmountOrATitle() {
    val inputs = Inputs(full.due, full.txns, full.todos)
    val c = build(inputs, private = false)
    assertEquals(listOf("2 to-dos due" to "", "Meeting" to "15:00", "Bill due" to "Tomorrow", "2 suggestions waiting" to ""), c.lines.map { it.text to it.detail })
    assertEquals("not even read", emptyList<String>(), inputs.asked)
  }

  @Test fun oneOfAThingReadsAsOne() {
    val one = Inputs(todos = listOf(OpenTodo(1, "x", now)))
    assertEquals(listOf("1 to-do due", "1 suggestion waiting"), build(one, 1, private = false).lines.map { it.text })
  }

  @Test fun eachCurrencyHasItsOwnLine() {
    val c = build(Inputs(txns = listOf(txn(1_000, "2026-12-25T10:00", currency = "USD"), txn(200_000, "2026-12-25T10:00"))), 0)
    assertEquals(listOf("PKR 2,000", "USD 10"), c.lines.map { it.detail })
  }

  @Test fun onlyTheSpendingKeepsItsDetailOnANarrowWidget() {
    assertEquals(listOf("Spent"), build().lines.mapNotNull { it.short })
  }

  @Test fun nothingToShowSaysSo() {
    val c = build(Inputs(), 0)
    assertTrue(c.lines.isEmpty())
    assertEquals("Nothing due today", c.empty)
    assertEquals(c.buttons, InflowWidgetContent.UNREADABLE.buttons)
  }

  @Test fun amountsShowUntilTheOwnerHidesThem() {
    assertTrue(InflowWidgetContent.showsPrivate(null))
    assertTrue(InflowWidgetContent.showsPrivate("1"))
    assertFalse(InflowWidgetContent.showsPrivate("0"))
  }

  @Test fun aTapIsTakenOnceAndTheLastOneWins() {
    OpenPlaceInbox.put(InflowPlace.MEDICINES)
    OpenPlaceInbox.put(InflowPlace.SEARCH)
    assertEquals(InflowPlace.SEARCH, OpenPlaceInbox.take())
    assertNull("never replayed", OpenPlaceInbox.take())
    OpenPlaceInbox.put(InflowPlace.MONEY)
    OpenPlaceInbox.put(null)   // the widget itself was tapped
    assertNull(OpenPlaceInbox.take())
  }

  @Test fun everyTargetIsAPlaceInflowOpensAndNothingElseIs() {
    val c = build()
    for (t in c.buttons.map { it.target } + c.lines.mapNotNull { it.target }) assertTrue(t, InflowPlace.of(t) != null)
    for (bad in listOf(null, "", "Money", "settings", "money ")) assertNull(InflowPlace.of(bad))
  }
}
