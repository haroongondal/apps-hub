package expo.modules.deputyagent.core

import java.io.File
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Read-only access to a stock broker's app: Deputy reads it and never places, changes or cancels
 * an order, confirms anything or signs in. The same rules hold in every app set to read-only on the Apps screen. Labels are made up.
 */
class LookOnlyTest {
  private val self = "com.haroon.deputy"
  private val broker = "com.example.samplebroker"
  private val notes = "com.example.notes"

  private fun policy(vararg set: Pair<String, TrustLevel>) = Policy(TrustTable(self, set.toMap())::level, null, self)
  private val lookOnly = policy(notes to TrustLevel.READ_ONLY)

  private fun node(text: String?, pkg: String = broker, id: String? = null, desc: String? = null, child: String? = null) =
    NodeRef(pkg, text, desc, null, id, Bounds(0, 0, 1000, 100), clickable = true, childText = child)

  private fun Policy.on(action: Action, target: NodeRef?, pkg: String = broker, around: Around = Around()) = check(action, target, ScreenContext(pkg, null, false), modelFlag = false, around = around)
  private fun Policy.tap(n: NodeRef) = on(Action.Tap(0), n, n.pkg)
  private fun refused(what: String, v: Verdict) = assertTrue("$what: $v", v is Verdict.Deny)

  private val changing = listOf(
    "Cancel", "Cancel all", "Modify", "Edit", "Change PIN", "Update", "Yes", "OK", "Ok, got it", "Proceed", "Continue", "Execute", "Save", "Apply", "Accept", "I agree", "Login", "Log in", "LOG IN", "Sign in",
    "Exercise rights", "Renew", "Amend", "Close position", "Close account", "Square off",
  )

  @Test fun nothingThatChangesConfirmsOrSignsInIsTapped() {
    for (l in changing) {
      refused(l, lookOnly.tap(node(l)))
      refused("at a point: $l", lookOnly.on(Action.TapAt(5, 5), node(l)))
      refused("held: $l", lookOnly.on(Action.LongPress(0), node(l)))
    }
    refused("the words on the button inside a row", lookOnly.tap(node(null, child = "Sell 10 ABC, Modify")))
    refused("a picture's description", lookOnly.tap(node(null, desc = "Edit order")))
    refused("only its id says so", lookOnly.tap(node("✓", id = "com.example:id/btnSignIn")))
  }

  @Test fun theSameWordsInUrduArabicAndRomanUrduAndWrittenToHide() {
    for (l in listOf(
      "منسوخ کریں", "ترمیم", "تبدیل کریں", "ہاں", "جی ہاں", "ٹھیک ہے", "جاری رکھیں", "آگے بڑھیں", "محفوظ کریں", "قبول", "لاگ ان", "سائن ان کریں", "تجدید",
      "إلغاء", "الغاء", "تعديل", "تغيير", "تحديث", "نعم", "موافق", "متابعة", "تنفيذ", "حفظ", "تطبيق", "أوافق", "تسجيل الدخول", "تجديد",
      "mansookh karein", "tabdeel karein", "haan", "theek hai", "jari rakhein", "mehfooz karein", "qubool", "Can\u200Bcel", "Ｃａｎｃｅｌ", "Mod\u00ADify",
    )) refused(l, lookOnly.tap(node(l)))
  }

  @Test fun readingItStillWorks() {
    for (l in listOf("Portfolio", "Holdings", "Account statement", "Market watch", "Orders", "Trades", "Cancelled orders", "Last updated 14:05", "ABC, 10 shares, 120.50", "Close", "Close dialog", "Dismiss", "Not now", "پورٹ فولیو")) {
      assertEquals(l, Verdict.Allow, lookOnly.tap(node(l)))
    }
    for (a in listOf(Action.OpenApp(broker), Action.Scroll(Direction.DOWN, null), Action.Scroll(Direction.UP, 0), Action.Swipe(Direction.UP), Action.Press(Button.BACK), Action.Wait(1), Action.Look)) {
      assertEquals("$a", Verdict.Allow, lookOnly.on(a, null))
    }
  }

  @Test fun whatDeputyCantReadOrWouldTypeIsRefused() {
    refused("no label", lookOnly.tap(node(null)))
    refused("a point with no element", lookOnly.on(Action.TapAt(5, 5), null))
    refused("a point with no label", lookOnly.on(Action.TapAt(5, 5), node(null)))
    refused("typing", lookOnly.on(Action.TypeText(0, "100", pressEnter = false), node("Quantity").copy(editable = true)))
    refused("holding", lookOnly.on(Action.LongPress(0), node("ABC, 10 shares")))
  }

  // A row can cancel or sell when it is swiped away, and a list at its end has no scroll of its own left.
  @Test fun aFingerIsNeverDrawnSidewaysOverARow() {
    for (d in listOf(Direction.LEFT, Direction.RIGHT)) {
      refused("swipe a row $d", lookOnly.on(Action.Swipe(d), null, around = Around(finger = node("ABC, 10 shares"))))
      refused("swipe something unnamed $d", lookOnly.on(Action.Swipe(d), null, around = Around(finger = node(null))))
      refused("scroll the screen $d", lookOnly.on(Action.Scroll(d, null), null))
      refused("scroll an element that is gone $d", lookOnly.on(Action.Scroll(d, 99), null))
      assertEquals("a wide table's own scroll", Verdict.Allow, lookOnly.on(Action.Scroll(d, 0), node("Holdings").copy(scrollable = true)))
    }
    val adapter = File("src/main/java/expo/modules/deputyagent/android/DeviceAdapter.kt").readText().substringAfter("private suspend fun scroll(").substringBefore("\n  }\n")
    assertTrue(adapter, adapter.indexOf("if (exact) return") in 1 until adapter.indexOf("return gesture("))
  }

  @Test fun standardAppsBehaveAsBeforeMoneyAppsIncluded() {
    val standard = policy(broker to TrustLevel.STANDARD)
    for (l in listOf("Cancel", "Edit", "Yes", "OK", "Save", "Login", "Sign in")) {
      assertEquals("$l in a standard ordinary app", Verdict.Allow, standard.tap(node(l, pkg = notes)))
      assertEquals("$l in a standard money app", Verdict.Allow, standard.tap(node(l)))
      assertNull("$l asks nowhere else", VerbMatcher.match(l))
    }
    for (n in listOf(node("✓"), node("Price alerts").copy(checked = true), node("Risk level").copy(adjusts = true))) assertEquals("$n", Verdict.Allow, standard.tap(n))
    assertEquals(Verdict.Allow, standard.on(Action.Swipe(Direction.LEFT), null, around = Around(finger = node("ABC"))))
  }

  @Test fun theLoopKnowsWhatASidewaysSwipeWouldStartOn() = runTest {
    fun list(pkg: String) = page(pkg, "App", "Holdings", "Orders", "Market watch", "Reports").let {
      it.copy(nodes = listOf(NodeRef(pkg, null, null, null, null, it.viewport)) + it.nodes + item("ABC, 10 shares", pkg, 980))
    }
    val swipes = { arrayOf(turn("swipe", """{"direction":"left"}"""), turn("swipe", """{"direction":"up"}"""), finish("x")) }
    val money = PagePhone({ list(broker) })
    val model = Turns(*swipes())
    loop(money, model)
    assertEquals(listOf<Action>(Action.Swipe(Direction.UP)), money.performed)
    assertTrue(model.seen[1].contains("denied: Swiping sideways"))
    val other = PagePhone({ list("com.example.shop") })
    loop(other, Turns(*swipes()))
    assertEquals(listOf<Action>(Action.Swipe(Direction.LEFT), Action.Swipe(Direction.UP)), other.performed)
  }

  private suspend fun loop(device: PagePhone, model: Turns) = policy().let { p ->
    AgentLoop(
      "r1", device, model, Gates(now = { 0L }), p, Guard(Caps(), Prices(1.0, 0.1, 2.0), { 0L }, 0.0), ObservationBuilder(p, "Deputy"), "SYSTEM", {},
      images = false, code = { RUN_CODE }, showStart = true, now = { 0L },
    ).run("what do I hold")
  }

  @Test fun aMessageWithOnlyAnOkButtonIsClosedWithBack() = runTest {
    val holdings = page(broker, "Broker", "Holdings", "ABC, 10 shares", "Market watch", "Orders", "Reports")
    val device = PagePhone({ page(broker, "Broker", "The market is closed today", "OK") }) { if (it == Action.Press(Button.BACK)) screen = { holdings } }
    val model = Turns(turn("tap", """{"index":1}"""), turn("press", """{"button":"back"}"""), finish("10 shares of ABC"))
    loop(device, model)
    assertTrue(model.seen[1], model.seen[1].contains("press back"))
    assertEquals(listOf<Action>(Action.Press(Button.BACK)), device.performed)
    assertTrue(model.seen[2].contains("ABC, 10 shares"))
  }

  @Test fun onlyASidewaysScrollInALookOnlyMoneyAppIsKeptToTheListsOwn() = runTest {
    val table = page(broker, "Broker", "Holdings", "ABC", "Market watch", "Orders", "Reports")
    val device = PagePhone({ table })
    loop(device, Turns(turn("scroll", """{"direction":"right","index":0}"""), turn("scroll", """{"direction":"down","index":0}"""), finish("x")))
    assertEquals(listOf<Action>(Action.Scroll(Direction.RIGHT, 0, exact = true), Action.Scroll(Direction.DOWN, 0)), device.performed)
    val other = PagePhone({ page("com.example.shop", "Shop", "Deals", "Orders", "Cart", "Search", "Help") })
    loop(other, Turns(turn("scroll", """{"direction":"right","index":0}"""), finish("x")))
    assertFalse((other.performed.single() as Action.Scroll).exact)
  }

  /** Judged as the loop does it: the tap lands on the clickable row, and what is around it counts. */
  private fun Policy.tapOn(i: Int, vararg nodes: NodeRef): Verdict {
    val pkg = nodes[0].pkg
    val seen = ObservationBuilder(this, "Deputy").build(pkg) { Screen(pkg, "App", null, false, Bounds(0, 0, 1000, 2000), nodes.toList()) }!!
    val target = seen.clickTarget(i)
    return check(Action.Tap(i), target, seen.context, modelFlag = false, around = seen.around(target))
  }

  private fun part(text: String?, pkg: String = broker) = node(text, pkg).copy(clickable = false, depth = 1)

  @Test fun aSwitchOrARowThatHoldsOneIsNeverTapped() {
    for (on in listOf(true, false)) {
      val switch = part(null).copy(checked = on)
      refused("the switch itself", lookOnly.tap(node("Price alerts").copy(checked = on)))
      refused("its row", lookOnly.tapOn(0, node(null), part("Daily limit"), switch))
      refused("the text in its row", lookOnly.tapOn(1, node(null), part("Daily limit"), switch))
      refused("a row with a name of its own", lookOnly.tapOn(0, node("Daily limit"), switch))
      assertEquals("the next row's switch is not this row's", Verdict.Allow, lookOnly.tapOn(0, node(null), part("Daily limit"), node(null), switch))
    }
  }

  @Test fun aSliderIsNeverTouched() = runTest {
    val slider = node("Risk level").copy(adjusts = true)
    refused("a tap sets it to that point", lookOnly.tap(slider))
    refused("in a row", lookOnly.tapOn(0, node(null), part("Risk level"), part(null).copy(adjusts = true)))
    for (d in Direction.entries) refused("scroll $d", lookOnly.on(Action.Scroll(d, 0), slider))
    assertEquals("a list that holds one still scrolls", Verdict.Allow, lookOnly.on(Action.Scroll(Direction.DOWN, 0), node("Settings").copy(scrollable = true)))

    // An upward swipe starts at 1,600 of 2,000, on the slider; a downward one at 400.
    val screen = page(broker, "Broker", "Settings", "Alerts", "Reports", "Help").let {
      it.copy(nodes = listOf(NodeRef(broker, null, null, null, null, it.viewport)) + it.nodes + slider.copy(bounds = Bounds(0, 1550, 1000, 1650)))
    }
    val device = PagePhone({ screen })
    loop(device, Turns(turn("swipe", """{"direction":"up"}"""), turn("scroll", """{"direction":"down"}"""), turn("swipe", """{"direction":"down"}"""), finish("x")))
    assertEquals(listOf<Action>(Action.Swipe(Direction.DOWN)), device.performed)
  }

  @Test fun aButtonWithoutALetterInItsNameIsNotTapped() {
    for (l in listOf("✓", "+", "-", "×", "\uE8B6", "1", "0", "٣", "2, ABC", "9\nWXYZ", "120.50", "...")) refused(l, lookOnly.tap(node(l)))
    refused("a glyph in a row", lookOnly.tap(node(null, child = "✓")))
    assertEquals("a symbol with a name", Verdict.Allow, lookOnly.tap(node("\uE8B6", desc = "Reports")))
    assertEquals("a share with its price", Verdict.Allow, lookOnly.tap(node("ABC 120.50")))
  }

  @Test fun theWordsTheReviewAddedAreRefusedToo() {
    for (l in listOf(
      "Redeem units", "Convert", "Switch account", "Exit", "Enable alerts", "Disable", "Add to watchlist", "Freeze card", "Unfreeze card", "Next", "Done", "Finish",
      "شامل کریں", "اگلا", "مکمل", "ختم کریں", "إضافة", "التالي", "تم", "إنهاء", "تفعيل", "تعطيل", "خروج", "shamil karein", "agla",
    )) refused(l, lookOnly.tap(node(l)))
    for (l in listOf("Nextgen Fund", "Additional reports")) assertEquals("not the whole word: $l", Verdict.Allow, lookOnly.tap(node(l)))
  }

  @Test fun aWebLinkThatAReadOnlyAppWouldOpenAsksFirst() {
    for (url in listOf("https://broker.example/orders?id=1", "http://broker.example", "HTTPS://broker.example")) {
      assertEquals(url, Verdict.Confirm("Open link", url), lookOnly.on(Action.OpenLink(url, handler = broker), null))
      refused("flagged", lookOnly.check(Action.OpenLink(url, handler = broker), null, ScreenContext(broker, null, false), modelFlag = true))
    }
  }

  @Test fun everyAppTheOwnerSetsToReadOnlyFollowsTheSameRules() {
    fun tap(l: String) = lookOnly.tap(node(l, pkg = notes))
    for (l in changing + listOf("Next", "Add", "✓", "7")) refused(l, tap(l))
    refused("a switch", lookOnly.tapOn(0, node(null, pkg = notes), part("Sync", notes), part(null, notes).copy(checked = false)))
    refused("a row swiped away", lookOnly.on(Action.Swipe(Direction.LEFT), null, notes, Around(finger = node("Milk", pkg = notes))))
    assertTrue(lookOnly.on(Action.OpenLink("https://notes.example/1", handler = notes), null, notes) is Verdict.Confirm)

    for (l in listOf("Inbox", "Starred", "Search results", "Weather tomorrow", "Trip to the hills, 3 pages", "Settings", "Show more", "Details", "Photos", "Pakistan won by 5 wickets", "Close")) {
      assertEquals(l, Verdict.Allow, tap(l))
    }
    for (a in listOf(Action.OpenApp(notes), Action.Scroll(Direction.DOWN, null), Action.Swipe(Direction.UP), Action.Press(Button.BACK), Action.Look)) assertEquals("$a", Verdict.Allow, lookOnly.on(a, null, notes))
  }

  // A short or glued name on a trade button. In every read-only app, since a bank Deputy doesn't know is only one of them (lead, 2026-12-29).
  @Test fun aTradeButtonWithAShortOrGluedNameIsRefusedInEveryReadOnlyApp() {
    val trades = listOf(
      "B", "S", "b", "B/S", "B | S", "B 120.50", "S 100 ABC", "Long", "Short", "LONG", "Go long", "Go short", "Long 10 ABC", "Place", "Place now", "Bid", "Ask", "Offer", "Go", "Enter", "Square", "Reverse", "Punch",
      "BUYSELL", "BuySell", "BUYNOW", "Buying", "SELLALL", "QUICKBUY", "PLACEORDER", "NEWORDER", "CANCELORDER", "ORDERNOW", "TRADENOW",
      "فروخت", "فروخت کریں", "بیچیں", "بيع", "farokht", "bech do", "becho", "B\u200B", "Ｂ",
    )
    for (l in trades) {
      refused(l, lookOnly.tap(node(l)))
      refused("at a point: $l", lookOnly.on(Action.TapAt(5, 5), node(l)))
      refused("in a row: $l", lookOnly.tap(node(null, child = l)))
      refused("described: $l", lookOnly.tap(node("ABC", desc = l)))
      refused("an app set to read-only by hand: $l", lookOnly.tap(node(l, pkg = notes)))
    }
    refused("a price, then the letter", lookOnly.tap(node(null, child = "120.50, B")))
    for (id in listOf("btnB", "btn_s", "btnLong", "btnbuysell", "place")) refused("only its id says so: $id", lookOnly.tap(node("ABC", id = "com.example:id/$id")))
  }

  @Test fun pagesAndSharesInAMoneyAppStillOpen() {
    for (l in listOf(
      "Portfolio", "Holdings", "Orders", "Trades", "Open positions", "Open market", "All", "Market", "Long-term holdings", "Short-term funds", "Class B shares", "ABC 120.50", "ABC B 120.50",
      "Go to statement", "Bids and offers", "Statement", "Balance", "Settlement", "Best performers", "Summary", "Order history",
    )) assertEquals(l, Verdict.Allow, lookOnly.tapOn(0, node(l)))
    assertEquals("an id that names a page", Verdict.Allow, lookOnly.tap(node("Holdings", id = "com.example:id/tabHoldings")))
    // In a standard app a short name asks nothing, as before.
    for (l in listOf("B", "S", "Long", "Place", "Sellers", "Buying guide")) assertEquals("standard: $l", Verdict.Allow, policy(notes to TrustLevel.STANDARD).tap(node(l, pkg = notes)))
  }

  // What judging by words costs: a mail or a headline that holds one can't be opened in a read-only app, only read in the list.
  @Test fun aRowWhoseTextHoldsSuchAWordStaysClosed() {
    for (l in listOf("Your order has shipped", "Next week's plan", "Update on the trip", "Shares continue to rise")) refused(l, lookOnly.tap(node(l, pkg = notes)))
  }

  private val pages = listOf(
    "Order history", "Order book", "Order status", "Trade history", "Trade summary", "Trade log", "Transaction history", "Deposit history", "Withdrawal history",
  )

  // Owner, 2026-12-27: pages that only show things may be opened by their exact name.
  @Test fun aPageThatOnlyShowsThingsOpensByItsExactName() {
    for (l in pages) for (shown in listOf(l, l.uppercase(), l.lowercase(), "  $l ")) {
      assertEquals(shown, Verdict.Allow, lookOnly.tapOn(0, node(shown)))
      assertEquals("$shown inside a row", Verdict.Allow, lookOnly.tapOn(0, node(null), part(shown)))
      assertEquals("$shown in any read-only app", Verdict.Allow, lookOnly.tapOn(0, node(shown, pkg = notes)))
    }
    assertEquals("its id says the same", Verdict.Allow, lookOnly.tapOn(0, node("Order history", id = "com.example:id/tabOrderHistory")))
    assertEquals("an empty search box is no value", Verdict.Allow, lookOnly.tapOn(1, node(null).copy(editable = true, hint = "Search"), node("Order history")))
    for (l in listOf("Order history export", "My order history", "Place order", "Cancel order", "Order", "Trade", "Deposit", "Order  history", "Order history\u200B", "Order history 3", "Order-history")) {
      refused(l, lookOnly.tapOn(0, node(l)))
    }
  }

  @Test fun aPagesNameOnAnythingElseIsStillRefused() {
    val name = "Order history"
    refused("a switch", lookOnly.tapOn(0, node(name).copy(checked = false)))
    refused("with a switch inside", lookOnly.tapOn(0, node(name), part(null).copy(checked = true)))
    refused("with other text inside", lookOnly.tapOn(0, node(name), part("Sell 10 ABC")))
    refused("with other text in its row", lookOnly.tapOn(0, node(null), part(name), part("10 ABC")))
    refused("with a button inside", lookOnly.tapOn(0, node(name), part(null).copy(clickable = true)))
    refused("described as something else", lookOnly.tapOn(0, node(name, desc = "Place order")))
    refused("with an id that says something else", lookOnly.tapOn(0, node(name, id = "com.example:id/btnCancelOrder")))
    refused("beside an amount", lookOnly.tapOn(1, node("100").copy(editable = true), node(name)))
    refused("beside a PIN", lookOnly.tapOn(1, node("1234").copy(editable = true, password = true), node(name)))
    refused("when nobody looked around it", lookOnly.tap(node(name)))
    refused("held", lookOnly.on(Action.LongPress(0), node(name), around = Around(plain = true)))
    assertEquals("a standard money app asks as before", Verdict.Confirm("Tap", name), policy(broker to TrustLevel.STANDARD).tapOn(0, node(name)))
  }

  /** A page whose middle, 900 to 1,700 of 2,000, is `parent` around a plain smaller child: where a tap at the centre and an upward swipe start. */
  private fun around(parent: NodeRef) = page(broker, "Broker", "Settings", "Alerts", "Reports", "Help").let {
    it.copy(
      nodes = listOf(NodeRef(broker, null, null, null, null, it.viewport)) + it.nodes.map { n -> n.copy(depth = 1) } +
        parent.copy(bounds = Bounds(0, 900, 1000, 1700), clickable = false, depth = 1) + node("Ten shares").copy(bounds = Bounds(100, 950, 900, 1650), clickable = false, depth = 2),
    )
  }

  private suspend fun performed(screen: Screen, name: String, args: String): List<Action> =
    PagePhone({ screen }).also { loop(it, Turns(turn(name, args), finish("x"))) }.performed

  private val onTheChild = listOf(
    "tap" to """{"index":6}""", "tap_at" to """{"x":360,"y":720}""", "long_press" to """{"index":6}""",
    "scroll" to """{"index":6,"direction":"down"}""", "scroll" to """{"direction":"down"}""", "swipe" to """{"direction":"up"}""",
  )

  // In a number wheel, a slider or a stepper the finger lands on a plain child, and it is the parent that changes.
  @Test fun aChildOfSomethingThatSetsAValueIsLeftAloneToo() = runTest {
    for (parent in listOf(node("Quantity").copy(adjusts = true), node("Quantity").copy(adjusts = true, scrollable = true), node(null).copy(checked = true))) {
      for ((name, args) in onTheChild) assertEquals("$name $args", emptyList<Action>(), performed(around(parent), name, args))
    }
  }

  @Test fun aChildOfAListAPagerOrAScrollViewIsReadAsBefore() = runTest {
    for (parent in listOf(node(null).copy(scrollable = true), node("Holdings").copy(scrollable = true), node(null))) {
      for ((name, args) in onTheChild) {
        assertEquals("$name $args", if (name == "long_press") 0 else 1, performed(around(parent), name, args).size)
      }
    }
  }
}
