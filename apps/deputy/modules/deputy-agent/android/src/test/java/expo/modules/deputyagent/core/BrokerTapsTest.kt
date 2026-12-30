package expo.modules.deputyagent.core

import java.io.File
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

/** The stock broker's app stays read-only for ever: six pages open by their exact name and nothing else is tapped, also with the owner's yes. Shares are made up. */
class BrokerTapsTest {
  private val self = "com.haroon.deputy"
  private val app = DefaultTrust.BROKER
  private val pages = listOf("Account", "Holdings", "Holding", "Home", "Logs", "Trade Log")

  private fun policy(vararg set: Pair<String, TrustLevel>) = Policy(TrustTable(self, set.toMap())::level, null, self)

  private fun node(text: String?, depth: Int = 0, desc: String? = null, y: Int = 0, clickable: Boolean = depth == 0) =
    NodeRef(app, text, desc, null, null, Bounds(0, y, 1000, y + 100), clickable = clickable, depth = depth)

  /** Judged as the loop does it: the tap lands on the clickable element, and what is in it counts. */
  private fun tap(vararg nodes: NodeRef, i: Int = 0, p: Policy = policy(), flag: Boolean = false): Verdict {
    val seen = ObservationBuilder(p, "Deputy").build(app) { Screen(app, "App", null, false, Bounds(0, 0, 1000, 2000), nodes.toList()) }!!
    val target = seen.clickTarget(i)
    return p.check(Action.Tap(i), target, seen.context, flag, seen.around(target))
  }

  private fun refused(what: String, v: Verdict) {
    assertTrue("$what: $v", v is Verdict.Deny)
    assertFalse("$what: the owner is not told to open the app further", (v as Verdict.Deny).reason.contains("standard"))
  }

  @Test fun theSixPagesOpenByTheirExactName() {
    for (l in pages) {
      assertEquals(l, Verdict.Allow, tap(node(l)))
      assertEquals("$l, named for a screen reader and written twice inside", Verdict.Allow, tap(node(null, desc = l), node(l, 1), node(l, 1).copy(visible = false)))
      assertEquals("$l while a field on the page holds a value", Verdict.Allow, tap(node(l), node("12 Dec", y = 300).copy(editable = true)))
    }
  }

  @Test fun everythingElseIsRefused() {
    for (l in listOf(
      "Watchlist", "Portfolio", "Orders", "Order Book", "Trade History", "Open Trades", "Account Statement", "View details", "Contact Us", "Settings", "Close", "ABC 120.50",
      "Buy", "Sell", "Trade", "Fund Withdrawal", "Withdraw Funds", "Switch To Virtual Trading", "Logout", "Show drop-down menu", "OK", "✓", "",
    )) refused(l, tap(node(l)))
    refused("part of a longer label", tap(node("Account 2")))
    refused("part of a longer label", tap(node("My Account")))
    refused("part of a longer label", tap(node("Account, tab 1 of 5")))
    refused("a name with a hidden character", tap(node("Acc\u200Bount")))
    refused("Holdings Buy", tap(node("Holdings Buy")))
    refused("two names", tap(node("Account", desc = "Fund Withdrawal")))
    refused("no name at all", tap(node(null)))
  }

  @Test fun aRowThatHoldsMoreThanTheNameIsRefused() {
    refused("a share's row", tap(node(null), node("ABC", 1), node("120.50", 1), node("Buy", 1), node("Sell", 1)))
    refused("a share's row called Holding", tap(node("Holding"), node("Buy", 1), node("Sell", 1)))
    refused("the page's name around a button", tap(node("Account"), node(null, 1, clickable = true)))
    refused("an element without a name of its own", tap(node(null), node("Account", 1)))
    refused("the name inside a row", tap(node(null), node("ABC", 1), node("Account", 1), i = 2))
    refused("a name that is no button, where a finger would land on whatever lies there", tap(node("Account", clickable = false)))
    refused("a switch", tap(node("Account").copy(checked = true)))
    refused("a row that holds a switch", tap(node("Account"), node("Account", 1).copy(checked = false)))
  }

  @Test fun aButtonInsideSomethingTappableThatHoldsMoreIsRefused() {
    val account = node("Account", 1, clickable = true)
    refused("in a share's row", tap(node(null), node("ABC", 1), node("Buy", 1), account, i = 3))
    refused("in a row with a button that has no name", tap(node(null), account, node(null, 1, clickable = true), i = 1))
    refused("further up", tap(node(null), node("Sell", 1), node(null, 1, clickable = false), node("Account", 2, clickable = true), i = 3))
    refused("in a row with a name of its own", tap(node("Fund Withdrawal"), account, i = 1))
    assertEquals("one that holds nothing else", Verdict.Allow, tap(node(null), account, node("Account", 2, clickable = false), i = 1))
    assertEquals("a bar that can't be tapped itself", Verdict.Allow, tap(node(null, clickable = false), account, node("Home", 1, clickable = true), i = 1))
  }

  @Test fun onlyOpeningScrollingAndTheSystemButtonsAreLeft() {
    val p = policy()
    val screen = ScreenContext(app, null, false)
    val page = node("Account").copy(scrollable = true)
    val looked = Around(alone = true, plain = true)
    fun on(a: Action, target: NodeRef?, flag: Boolean = false, around: Around = looked) = p.check(a, target, screen, flag, around)
    for (a in listOf(Action.OpenApp(app), Action.Press(Button.BACK), Action.Wait(1), Action.Look)) assertEquals("$a", Verdict.Allow, on(a, null))
    for (d in listOf(Direction.DOWN, Direction.UP)) assertEquals("the list itself, $d", Verdict.Allow, on(Action.Scroll(d, 0, exact = true), page))
    refused("a finger over the whole screen", on(Action.Scroll(Direction.DOWN, null), null))
    assertEquals("a list's own", Verdict.Allow, on(Action.Scroll(Direction.LEFT, 0, exact = true), page))
    refused("a finger drawn sideways", on(Action.Scroll(Direction.LEFT, null), null))
    refused("a number wheel", on(Action.Scroll(Direction.DOWN, 0), page.copy(adjusts = true)))
    refused("at a point", on(Action.TapAt(5, 5), page))
    refused("at a point with nothing there", on(Action.TapAt(5, 5), null))
    refused("held", on(Action.LongPress(0), page))
    refused("typed", on(Action.TypeText(0, "100", pressEnter = false), page.copy(editable = true)))
    for (d in Direction.entries) refused("swiped $d", on(Action.Swipe(d), null, around = Around(finger = node("ABC"))))
    refused("a link the app would open", p.check(Action.OpenLink("https://example.com/order", app), null, ScreenContext("com.chat", null, false), false))
    refused("the model calls it irreversible", on(Action.Tap(0), page, flag = true))
    refused("nobody looked around it", on(Action.Tap(0), page, around = Around()))
    refused("an element whose app Android does not name", p.check(Action.Tap(0), node("Sell").copy(pkg = ""), screen, false))
  }

  @Test fun noChoiceOnTheAppsScreenOpensItFurther() {
    val stored = policy(app to TrustLevel.STANDARD)
    refused("standard from before", tap(node("Sell"), p = stored))
    assertEquals(Verdict.Allow, tap(node("Account"), p = stored))
    val table = TrustTable(self, mapOf(app to TrustLevel.STANDARD))
    assertEquals(TrustLevel.READ_ONLY, table.level(app))
    val e = assertThrows(IllegalArgumentException::class.java) { table.set(app, TrustLevel.STANDARD, "Sample Broker", "Sample Broker") }
    assertTrue(e.message!!, e.message!!.contains("only reads"))
    assertEquals("it can still be blocked", TrustLevel.BLOCKED, TrustTable(self, mapOf(app to TrustLevel.BLOCKED)).level(app))
    refused("the rule does not lean on the table", tap(node("Sell"), p = Policy({ TrustLevel.STANDARD }, null, self)))
  }

  /** What is pressed when the model taps element [i] of [seen], which is [then] by the time it answers. */
  private suspend fun pressed(seen: List<NodeRef>, i: Int, then: List<NodeRef> = seen): List<NodeRef> {
    val pkg = seen[0].pkg
    fun screen(nodes: List<NodeRef>) = Screen(pkg, "App", null, false, Bounds(0, 0, 1000, 2000), nodes)
    val phone = PagePhone({ screen(seen) })
    val live = LivePhone(phone)
    val model = Turns(turn("tap", """{"index":$i}"""), finish("x"))
    val thinking = object : LlmProvider {
      override suspend fun step(history: List<Msg>, tools: List<ToolSpec>) = model.step(history, tools).also { phone.screen = { screen(then) } }
    }
    val p = policy()
    AgentLoop(
      "r1", live, thinking, Gates(now = { 0L }), p, Guard(Caps(), Prices(1.0, 0.1, 2.0), { 0L }, 0.0), ObservationBuilder(p, "Deputy"), "SYSTEM", {},
      images = false, code = { RUN_CODE }, showStart = true, now = { 0L },
    ).run("read my account")
    return live.pressed
  }

  @Test fun ofTwoElementsInOnePlaceNoneIsPressed() = runTest {
    val account = node("Account")
    val sell = node("Sell")
    assertEquals("alone", listOf(account), pressed(listOf(account), 0))
    assertEquals("under Sell", emptyList<NodeRef>(), pressed(listOf(sell, account), 1))
    assertEquals("over Sell", emptyList<NodeRef>(), pressed(listOf(account, sell), 0))
    assertEquals("Sell fades in over it while the model thinks", emptyList<NodeRef>(), pressed(listOf(account), 0, listOf(sell, account)))
    assertEquals("Sell took its place", emptyList<NodeRef>(), pressed(listOf(account), 0, listOf(sell)))
    assertEquals("another name for a screen reader", emptyList<NodeRef>(), pressed(listOf(account), 0, listOf(account.copy(desc = "Sell"))))
  }

  @Test fun anElementThatHoldsMoreByTheTimeItIsPressedIsNot() = runTest {
    val bar = node(null, clickable = false)
    val account = node("Account", 1, clickable = true)
    val more = listOf(
      "Sell inside it" to listOf(bar, account, node("Sell", 2)),
      "a button without a name inside it" to listOf(bar, account, node(null, 2, clickable = true)),
      "a switch inside it" to listOf(bar, account, node("Account", 2).copy(checked = false)),
      "a share's row around it" to listOf(bar.copy(clickable = true), account, node("Sell", 1)),
      "no button any more" to listOf(bar, account.copy(clickable = false)),
    )
    assertEquals("nothing changed", listOf(account), pressed(listOf(bar, account), 1))
    for ((what, then) in more) assertEquals(what, emptyList<NodeRef>(), pressed(listOf(bar, account), 1, then))
  }

  @Test fun inOtherAppsTheElementThatWasJudgedIsPressedAndNotTheOneInItsPlace() = runTest {
    val bank = "com.sample.bank"
    fun row(text: String?, depth: Int = 0) = node(text, depth).copy(pkg = bank)
    assertEquals("their own words", listOf(row("Statement")), pressed(listOf(row("Pay now"), row("Statement")), 1))
    val rows = listOf(row(null), row("Pay now", 1), row(null).copy(hint = "second"), row("Statement", 1))
    assertEquals("the words inside them", listOf(rows[2]), pressed(rows, 2))
    assertEquals("a price that ticks inside a row", listOf(row(null)), pressed(listOf(row(null), row("ABC 120.50", 1)), 0, listOf(row(null), row("ABC 120.60", 1))))
    val send = item("Send", "com.chat", 100)
    assertEquals("what the owner approved", 1, DeviceRules.live(Action.Tap(1), send, listOf(send.copy(text = "Delete"), send), setOf("com.chat"), { error("read anew") }) { listOf(send.copy(text = "Delete"), send)[it] })
    val pin = send.copy(text = "1234", password = true, editable = true)
    assertEquals("a password field, whose text is never kept", 0, DeviceRules.live(Action.Tap(0), pin.copy(text = null), listOf(pin), setOf("com.chat"), { error("read anew") }) { pin })
    val nameless = send.copy(pkg = "")
    assertEquals("one that turns out to be another app's", null, DeviceRules.live(Action.Tap(0), nameless, listOf(nameless), setOf("com.chat", ""), { error("read anew") }) { nameless.copy(pkg = app) })
  }

  @Test fun aNameThePageChangesBetweenTheLookAndTheTapIsNotTapped() = runTest {
    val others = arrayOf("Holdings", "Home", "Logs", "Notes")
    val phone = PagePhone({ page(app, "App", "Account", *others) })
    val model = Turns(turn("tap", """{"index":0}"""), finish("x"))
    val changing = object : LlmProvider {
      override suspend fun step(history: List<Msg>, tools: List<ToolSpec>) = model.step(history, tools).also { phone.screen = { page(app, "App", "Sell", *others) } }
    }
    val p = policy()
    AgentLoop(
      "r1", LivePhone(phone), changing, Gates(now = { 0L }), p, Guard(Caps(), Prices(1.0, 0.1, 2.0), { 0L }, 0.0), ObservationBuilder(p, "Deputy"), "SYSTEM", {},
      images = false, code = { RUN_CODE }, showStart = true, now = { 0L },
    ).run("read my account")
    assertEquals(emptyList<Action>(), phone.performed)
    assertTrue(model.seen[1], model.seen[1].contains("stale_screen"))
  }

  /**
   * What reaches the glass. Every finger of DeviceAdapter goes through this: a tap or a scroll the element didn't take, a long press, a swipe, a point.
   * `read`: the apps at the last read. `now`: the packages of the app windows each time they are looked at, "" for one Android can't name.
   */
  private suspend fun fingers(read: Set<String>, vararg now: List<String>): Int {
    var drawn = 0
    var looks = 0
    val said = DeviceRules.touch(intArrayOf(500, 500, 500, 500), read, { now[minOf(looks++, now.size - 1)] }, null, { emptyList() }, { null }) { "Done.".also { drawn++ } }
    assertEquals(said, drawn == 0, said.startsWith("not run"))
    assertTrue("looked $looks times", looks <= 2)
    return drawn
  }

  @Test fun noFingerIsDrawnForAnyAppWhileThatAppIsOnTheScreen() = runTest {
    val chat = listOf("com.chat")
    assertEquals("in front", 0, fingers(setOf(app), listOf(app)))
    assertEquals("beside or floating over the app that was meant", 0, fingers(setOf("com.chat", app), chat + app))
    assertEquals("it came up after the last read", 0, fingers(setOf("com.chat"), chat + app))
    assertEquals("it was there at the last read and may still be going", 0, fingers(setOf("com.chat", app), chat))
    assertEquals("a window that has no name, asked twice, could be it", 0, fingers(setOf("com.chat"), chat + "", chat + ""))
    assertEquals("a window that turns out to be it", 0, fingers(setOf("com.chat"), chat + "", chat + app))
  }

  @Test fun onANormalScreenEveryOtherAppKeepsItsFinger() = runTest {
    assertEquals(1, fingers(setOf("com.chat"), listOf("com.chat")))
    assertEquals("two apps side by side", 1, fingers(setOf("com.chat", "com.example.notes"), listOf("com.chat", "com.example.notes")))
    assertEquals("a window that was still starting", 1, fingers(setOf("com.chat"), listOf("com.chat", ""), listOf("com.chat", "com.example.notes")))
    assertEquals("an element without a package at the last read", 1, fingers(setOf("com.chat", ""), listOf("com.chat")))
  }

  @Test fun anElementWithoutAPackageIsItsWhereverItStandsOnTheScreen() {
    val chat = NodeRef("com.chat", "Send", null, null, null, Bounds(0, 0, 1000, 100), clickable = true)
    val row = node("ABC", y = 1200).copy(pkg = "")
    fun beside(vararg windows: String) = policy().let { p ->
      val seen = ObservationBuilder(p, "Deputy").build("com.chat") { Screen("com.chat", "Chat", null, false, Bounds(0, 0, 1000, 2000), listOf(chat, row), windows = windows.map { Area(it, Bounds(0, 0, 1000, 1000)) }) }!!
      p.check(Action.Tap(1), seen.clickTarget(1), seen.context, false, seen.around(row))
    }
    refused("in the window beside the app in front", beside("com.chat", app))
    assertEquals("that app is nowhere on the screen", Verdict.Allow, beside("com.chat"))
  }

  @Test fun aListThatDoesNotScrollGetsNoFingerEither() = runTest {
    for (pkg in listOf(app, "")) {
      val list = page(app, "App", "ABC", "Home", "Logs", "Notes", "Account").let { s -> s.copy(nodes = s.nodes.map { it.copy(pkg = pkg) }) }
      val phone = PagePhone({ list })
      val p = policy()
      val scrolls = arrayOf(turn("scroll", """{"direction":"right","index":0}"""), turn("scroll", """{"direction":"down","index":0}"""), finish("x"))
      AgentLoop(
        "r1", phone, Turns(*scrolls), Gates(now = { 0L }), p, Guard(Caps(), Prices(1.0, 0.1, 2.0), { 0L }, 0.0), ObservationBuilder(p, "Deputy"), "SYSTEM", {},
        images = false, code = { RUN_CODE }, showStart = true, now = { 0L },
      ).run("read my account")
      // Exact: a short finger drawn inside a share's row that doesn't scroll would count as a tap on it.
      assertEquals("package '$pkg'", listOf<Action>(Action.Scroll(Direction.RIGHT, 0, exact = true), Action.Scroll(Direction.DOWN, 0, exact = true)), phone.performed)
    }
  }

  @Test fun everyFingerGoesThroughThatOneRule() {
    val adapter = File("src/main/java/expo/modules/deputyagent/android/DeviceAdapter.kt").readText()
    assertEquals(1, Regex("""dispatchGesture\(""").findAll(adapter).count())
    assertEquals(1, Regex("""(?<!fun )\bdispatch\(""").findAll(adapter).count())
    assertTrue(adapter.contains("DeviceRules.touch(line, onScreen, apps, own, now, name) { dispatch(s, line, ms) }"))
    val apps = adapter.substringAfter("    val apps = {\n").substringBefore("\n    }\n")
    assertTrue("read anew: $apps", apps.trim().startsWith("s.clearCache()"))
    assertTrue("app windows alone, so the keyboard, System UI, Deputy's chip and Halo's bubble never stop a finger: $apps", apps.contains("s.windows.filter { it.type == AccessibilityWindowInfo.TYPE_APPLICATION }.map { area(it).pkg }"))
    assertTrue("the apps of the very read the elements come from", adapter.contains(".also { onScreen = it.apps }"))
    assertTrue("a tap draws no finger of its own accord", adapter.contains("if (action.finger) press(s, n, 50) else if (n.isClickable && n.performAction(AccessibilityNodeInfo.ACTION_CLICK)) \"Tapped.\" else DeviceRules.NO_CLICK"))
    assertEquals("one place that clicks", 1, Regex("ACTION_CLICK").findAll(adapter).count())
    assertTrue("on what DeviceRules.live gave", adapter.contains("DeviceRules.live(action, it, refs, onScreen, { again(s) }, now) } ?: return STALE\n    return act(infos[i])"))
  }
}
