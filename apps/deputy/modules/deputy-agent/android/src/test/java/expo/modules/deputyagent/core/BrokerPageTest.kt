package expo.modules.deputyagent.core

import java.io.File
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

/** The totals on the broker app's account page, paired by where they stand. Every amount and share is made up. */
class BrokerPageTest {
  @get:Rule val dir = TemporaryFolder()
  private val app = DefaultTrust.BROKER

  private val made = linkedMapOf(
    "Ledger Balance" to "1,000.50", "Liquidity Total" to "2,000.00", "Account Worth" to "1,23,456.00", "Free Cash" to "300.25", "Portfolio Holdings" to "120,000.00",
    "Total Loss" to "-789.10", "Investment Value" to "120,789.10", "Current Value" to "120,000.00", "Realised P/L" to "45.00",
  )

  private fun text(t: String?, x: Int, y: Int, w: Int = 400, h: Int = 40, depth: Int = 1, clickable: Boolean = false) =
    NodeRef(app, t, null, null, null, Bounds(x, y, x + w, y + h), clickable = clickable, depth = depth)

  /** Label on the left, its amount on the right of the same row. */
  private fun rows(page: Map<String, String?> = made) = page.entries.flatMapIndexed { i, (l, a) -> listOf(text(l, 40, 200 + i * 80), text(a, 700, 205 + i * 80, w = 300, h = 50)) }

  /** Three columns; the amount directly under its label. `gap` 0: nothing between any two lines. */
  private fun grid(page: Map<String, String?> = made, gap: Int = 8) = page.entries.flatMapIndexed { i, (l, a) ->
    val x = 40 + i % 3 * 340
    val y = 200 + i / 3 * (100 + 2 * gap)
    listOf(text(l, x, y, w = 300), text(a, x, y + 40 + gap, w = 200, h = 60))
  }

  private fun screen(nodes: List<NodeRef>, pkg: String = app) = Screen(pkg, "App", null, false, Bounds(0, 0, 1080, 2400), listOf(NodeRef(pkg, null, null, null, null, Bounds(0, 0, 1080, 2400))) + nodes)

  private fun read(nodes: List<NodeRef>, pkg: String = app): Map<String, String>? {
    val policy = Policy({ TrustLevel.READ_ONLY }, null, "com.haroon.deputy")
    return BrokerPage.read(ObservationBuilder(policy, "Deputy").build(pkg) { screen(nodes, pkg) }!!, 5L)?.also { assertEquals(5L, it.at) }?.figures
  }

  private fun with(vararg change: Pair<String, String?>) = LinkedHashMap<String, String?>(made).apply { putAll(change) }

  @Test fun bothLayoutsGiveEveryLabelItsOwnAmount() {
    assertEquals(made, read(rows()))
    assertEquals(made, read(grid()))
    assertEquals("lines that touch", made, read(grid(gap = 0)))
    assertEquals("the order is the page's own, however the tree is ordered", made.entries.toList(), read(grid().reversed())!!.entries.toList())
    assertEquals("a label as wide as the row, with the amount over its end", made, read(rows().map { if (it.text in made) it.copy(bounds = it.bounds.copy(left = 0, right = 1080)) else it }))
    assertEquals("a colon", made, read(rows().map { if (it.text in made) it.copy(text = it.text + ":") else it }))
  }

  @Test fun aLabelWithoutOneClearAmountIsLeftOutAndItsNeighboursStayRight() {
    for (layout in listOf<(Map<String, String?>) -> List<NodeRef>>({ rows(it) }, { grid(it) })) {
      for (none in listOf(null, "", "--", "-", "N/A", "1.2M", "12.5%", "-789.10 (-3.40)", "789.10-", "$5.00", "+-5", "(+5.00)", "1,23", "789.10 (-3.40%)", "789.10 -3.4%", "+789.10 (\u22123.40%)")) {
        for (name in listOf("Liquidity Total", "Total Loss", "Realised P/L")) assertEquals("$name: $none", made - name, read(layout(with(name to none))))
      }
    }
    assertEquals("two amounts beside it", made - "Free Cash", read(rows() + text("9.99", 1010, 445, w = 60)))
    assertEquals("the label twice", made - "Free Cash", read(rows() + text("Free Cash", 40, 1500) + text("9.99", 700, 1500)))
    assertEquals("a minus drawn on its own", made - "Total Loss", read(rows(with("Total Loss" to "789.10")) + text("-", 660, 605, w = 20)))
    assertEquals("a percent that fell beside an amount without a minus", made - "Total Loss", read(rows(with("Total Loss" to "789.10")) + text("(-3.40%)", 1010, 605, w = 60)))
    assertEquals("it is the amount's right before it, not its neighbours'", made - "Account Worth", read(grid() + text("(-1.00%)", 930, 248, w = 90, h = 60)))
    assertEquals("the same under it", made - "Total Loss", read(grid(with("Total Loss" to "789.10"), gap = 30) + text("(-3.40%)", 720, 492, w = 100, h = 26)))
    val right = rows().map { if (it.text == "-789.10") it.copy(bounds = it.bounds.copy(left = 500, right = 700)) else it } + text("(-3.40%)", 720, 605, w = 280, h = 50)
    assertEquals("under the amount of the line above, with its own amount beside it", made, read(right))
    assertEquals("the same before it", made - "Total Loss", read(rows(with("Total Loss" to "789.10")) + text("-3.4%", 600, 605, w = 60)))
    assertEquals("a percent that rose", made, read(rows() + text("(+1.20%)", 1010, 845, w = 60)))
    assertEquals("both a loss and a profit", made - "Total Loss", read(rows(LinkedHashMap(made).apply { put("Total Profit", "5.00") })))
  }

  @Test fun anAmountKeepsItsSignAndLosesOnlyWhatIsNoPartOfIt() {
    for ((shown, kept) in listOf(
      "-789.10" to "-789.10", "\u2212789.10" to "-789.10", "(789.10)" to "-789.10", "(-789.10)" to "-789.10", "PKR -789.10" to "-789.10", "-Rs. 789.10" to "-789.10",
      "-789.10 (-3.40%)" to "-789.10", "-789.10 -3.4%" to "-789.10", "789.10" to "789.10", "+789.10" to "789.10", "Rs 1,000" to "1,000", "0.00" to "0.00", "500" to "500",
    )) assertEquals(shown, kept, read(rows(with("Total Loss" to shown)))?.get("Total Loss"))
    assertEquals("the percent and the currency as their own elements", made, read(rows() + text("PKR", 640, 205, w = 50) + text("(-3.40%)", 1010, 605, w = 60)))
  }

  @Test fun aPageThatWritesTheAmountFirstIsNotPairedWrongly() {
    val above = made.entries.flatMapIndexed { i, (l, a) -> listOf(text(a, 40, 200 + i * 100, h = 50), text(l, 40, 255 + i * 100)) }
    assertNull("amounts above their labels", read(above))
    val aboveInRows = grid().map { n -> (if (n.text in made) 70 else -48).let { d -> n.copy(bounds = n.bounds.copy(top = n.bounds.top + d, bottom = n.bounds.bottom + d)) } }
    assertNull("the same in a grid", read(aboveInRows))
    val left = made.entries.flatMapIndexed { i, (l, a) -> listOf(text(a, 20 + i % 2 * 540, 200 + i / 2 * 80, w = 150), text(l, 200 + i % 2 * 540, 200 + i / 2 * 80, w = 300)) }
    assertNull("amounts on the left", read(left))
  }

  @Test fun aSharesRowIsNeverRead() {
    fun share(y: Int) = listOf(
      text(null, 0, y, w = 1080, h = 300, clickable = true), text("ABC", 40, y + 10, depth = 2), text("Buy", 40, y + 60, w = 80, depth = 2), text("Sell", 200, y + 60, w = 80, depth = 2),
      text("Current Value", 40, y + 110, depth = 2), text("77.70", 700, y + 110, depth = 2),
    )
    assertEquals("a label inside it changes nothing", made, read(rows() + share(1000)))
    val lone = listOf(text(null, 0, 885, w = 1080, h = 60, clickable = true), text("77.70", 40, 890, depth = 2), text("Buy", 700, 890, w = 80, depth = 2), text("Sell", 800, 890, w = 80, depth = 2))
    assertEquals("nor does it lend an amount to a label above it", made - "Realised P/L", read(rows(with("Realised P/L" to null)) + lone))
    assertEquals("a row that says it all by itself", made, read(rows() + text("ABC, Buy 10, Sell 0, Current Value", 0, 1000, w = 1080, clickable = true) + text("77.70", 700, 1000)))
  }

  @Test fun onlyTheAccountPageOfThatAppOnceItHasLoaded() {
    assertEquals("the page itself", made, read(rows()))
    assertNull("another page", read(rows(made - "Account Worth")))
    assertNull("another page", read(rows(made - "Ledger Balance")))
    assertNull("another app", read(rows().map { it.copy(pkg = "com.example.shop") }, "com.example.shop"))
    assertNull("another app's window beside it", read(rows().map { it.copy(pkg = "com.example.shop") } + text("Hello", 0, 0)))
    assertNull("a spinner", read(rows() + text(null, 500, 1500).copy(busy = true)))
    assertNull("still loading", read(rows() + text("Loading", 500, 1500)))
    assertNull("nothing but zeros is a page that has not filled in", read(rows(made.mapValues { "0.00" })))
    assertEquals("what is not drawn does not count", made - "Free Cash", read(rows().map { if (it.text == made["Free Cash"]) it.copy(visible = false) else it }))
  }

  private fun store(name: String = "reading.json") = BrokerStore(File(dir.root, name))

  @Test fun theNewestReadingReplacesTheOneBefore() {
    assertNull(store().get())
    store().offer(BrokerReading(1L, made))
    assertEquals(BrokerReading(1L, made), store().get())
    val later = BrokerReading(2L, LinkedHashMap(made - "Total Loss").apply { put("Total Profit", "5.00") })
    store().offer(later)
    assertEquals("a loss that became a profit is the same line of the page", later, store().get())
    assertEquals("one file, nothing left beside it", listOf("reading.json"), dir.root.list()!!.toList())
    store().clear()
    assertNull(store().get())
    assertFalse(File(dir.root, "reading.json").exists())
  }

  @Test fun aHalfLoadedPageNeverReplacesAGoodReading() {
    store().offer(BrokerReading(1L, made))
    store().offer(BrokerReading(2L, made - "Free Cash"))
    store().offer(BrokerReading(3L, made - "Total Loss"))
    assertEquals(1L, store().get()?.at)
    store("half.json").offer(BrokerReading(1L, made - "Free Cash"))
    store("half.json").offer(BrokerReading(2L, made))
    assertEquals("the whole page replaces half of one", BrokerReading(2L, made), store("half.json").get())
  }

  @Test fun aLineThatIsGoneForGoodHoldsTheOldFiguresForADayAtMost() {
    val day = 24 * 60 * 60_000L
    val shorter = made - "Free Cash"
    store().offer(BrokerReading(1L, made))
    store().offer(BrokerReading(1L + day, shorter))
    assertEquals("a day old", BrokerReading(1L, made), store().get())
    store().offer(BrokerReading(2L + day, shorter))
    assertEquals("over a day old", BrokerReading(2L + day, shorter), store().get())
    store().offer(BrokerReading(3L + day, made))
    assertEquals("the line is back", 3L + day, store().get()?.at)
    store().offer(BrokerReading(5L, shorter))
    assertEquals("kept while the phone's clock was ahead", 5L, store().get()?.at)
  }

  @Test fun aDamagedFileIsNoReadingAndTheNextOneIsKept() {
    for (bad in listOf("", "{", "[]", "{}", """{"at":"x","figures":{}}""", """{"at":1,"figures":{"Free Cash":5}}""", """{"at":1,"figures":{"Something Else":"5"}}""", """{"at":1,"figures":{"Free Cash":"5 or 6"}}""", """{"at":1,"figures":{}}""")) {
      File(dir.root, "reading.json").writeText(bad)
      assertNull(bad, store().get())
    }
    store().offer(BrokerReading(2L, made))
    assertEquals(2L, store().get()?.at)
  }

  private suspend fun run(phone: PagePhone, model: Turns, showStart: Boolean = true): Pair<List<BrokerReading>, List<RunEvent>> {
    val p = Policy(TrustTable("com.haroon.deputy", emptyMap())::level, null, "com.haroon.deputy")
    val kept = mutableListOf<BrokerReading>()
    val events = mutableListOf<RunEvent>()
    AgentLoop(
      "r1", phone, model, Gates(now = { 0L }), p, Guard(Caps(), Prices(1.0, 0.1, 2.0), { 0L }, 0.0), ObservationBuilder(p, "Deputy"), "SYSTEM", events::add,
      images = false, code = { RUN_CODE }, showStart = showStart, onPage = { obs -> BrokerPage.read(obs, 7L)?.let(kept::add) }, now = { 0L },
    ).run("read my account")
    return kept to events
  }

  @Test fun aRunThatStandsOnThePageReadsItAndTheLogHoldsNoFigure() = runTest {
    val home = screen(listOf("Account", "Holdings", "Logs", "Home", "Watchlist").mapIndexed { i, l -> text(l, i * 200, 2300, w = 180, clickable = true) })
    val phone = PagePhone({ home }) { if (it is Action.Tap) screen = { screen(rows()) } }
    val (kept, events) = run(phone, Turns(turn("tap", """{"index":1}"""), finish("I looked.")))
    assertEquals(listOf(BrokerReading(7L, made)), kept)
    for (e in events) for (a in made.values) assertFalse("$e", e.toString().contains(a))
  }

  @Test fun aPageThatFillsInIsReadOnceItHas() = runTest {
    var reads = 0
    val half = made.mapValues { (name, amount) -> if (name == "Free Cash") "0.00" else amount }
    val phone = PagePhone({ screen(rows(if (++reads < 6) half else made)) })
    val (kept, _) = run(phone, Turns(finish("I looked.")))
    assertEquals(listOf(BrokerReading(7L, made)), kept)
  }

  @Test fun aRunThatHasUsedUpItsWaitsStillReadsAPageWithAZeroOnIt() = runTest {
    val zero = LinkedHashMap(made).apply { put("Realised P/L", "0.00") }
    var steps = 0
    // Three pages that never stop loading take the 30 s a run waits in all.
    val phone = PagePhone({ if (steps < 3) page("com.shop", "Shop", "Loading", "Page $steps") else screen(rows(zero)) }) { steps++ }
    val wait = turn("wait", """{"seconds":1}""")
    val (kept, _) = run(phone, Turns(wait, wait, wait, finish("I looked.")))
    assertEquals(listOf(BrokerReading(7L, zero)), kept)
    assertEquals("and waits no longer than it has to", PageCheck.RUN_MS + 3_000, testScheduler.currentTime)
  }

  @Test fun aPageThatIsStillFillingInWhenItsWaitEndsIsReadOnlyOnceItStandsStill() = runTest {
    val half = LinkedHashMap(made).apply { put("Free Cash", "0.00"); put("Realised P/L", "0.00") }
    val whole = LinkedHashMap(made).apply { put("Realised P/L", "0.00") }
    val wait = turn("wait", """{"seconds":1}""")
    for ((again, expected) in listOf(emptyList<List<ToolCall>>() to emptyList(), listOf(wait) to listOf(BrokerReading(7L, whole)))) {
      var steps = 0
      var reads = 0
      // As above, the 30 s are gone; then the account page changes 2.5 s into the 3 s it still gets.
      val phone = PagePhone({ if (steps < 3) page("com.shop", "Shop", "Loading", "Page $steps") else screen(rows(if (++reads < 6) half else whole)) }) { steps++ }
      val (kept, _) = run(phone, Turns(wait, wait, wait, *again.toTypedArray(), finish("I looked.")))
      assertEquals("looked again: ${again.size}", expected, kept)
    }
  }

  @Test fun inMarketHoursAPageIsReadWhileItsFiguresTick() = runTest {
    var reads = 0
    val shown = mutableListOf<Map<String, String>>()
    val phone = PagePhone({
      reads++
      val page = LinkedHashMap(made).apply { put("Current Value", "120,0$reads.00"); put("Total Loss", if (reads % 2 == 0) "-789.10" else "+7.05"); put("Realised P/L", "0.00") }
      screen(rows(page)).also { shown += page.mapValues { (_, a) -> a.removePrefix("+") } }
    })
    val (kept, _) = run(phone, Turns(turn("wait", """{"seconds":1}"""), finish("I looked."), finish("Held back."), finish("Held back.")))
    assertEquals("once for each look, and a tick holds no answer back, with the figures as they stood", 2, kept.size)
    for (k in kept) assertTrue("$k", k.figures in shown)
    assertEquals("a page that stood still isn't waited for again", PageCheck.STILL_MS, testScheduler.currentTime)
  }

  @Test fun aPageWhoseZerosFillInOneByOneIsReadOnlyOnceTheyHave() = runTest {
    val late = listOf("Free Cash", "Portfolio Holdings", "Investment Value")
    var reads = 0
    // A zero fills in every 2 s, a figure ticks all the time, and one zero is real.
    val phone = PagePhone({
      reads++
      screen(rows(LinkedHashMap(made).apply { late.drop(reads / 4).forEach { put(it, "0.00") }; put("Current Value", "120,0$reads.00"); put("Realised P/L", "0.00") }))
    })
    val (kept, _) = run(phone, Turns(finish("I looked."), finish("Held back."), finish("Held back.")))
    assertEquals(late.map { made[it] }, late.map { kept.single().figures[it] })
    assertEquals("0.00", kept.single().figures["Realised P/L"])
  }

  @Test fun theAppThatWasOpenBeforeTheTaskIsNotReadEither() = runTest {
    val (kept, _) = run(PagePhone({ screen(rows()) }), Turns(finish("Nothing to do.")), showStart = false)
    assertTrue("$kept", kept.isEmpty())
  }
}
