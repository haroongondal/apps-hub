package expo.modules.deputyagent.core

import kotlinx.coroutines.launch
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** A finger presses whatever lies on top, and nothing on a read says which that is: everything it could press is judged. */
class StackedTapTest {
  private val chat = "com.chat"
  private val bank = "com.sample.bank" // look-only by its name
  private val small = Bounds(0, 1000, 1000, 1100)
  private val large = Bounds(0, 900, 1000, 1400)
  private val point = turn("tap_at", """{"x":360,"y":756}""") // 500, 1050 on the screen

  private fun button(text: String?, b: Bounds = small, pkg: String = chat, depth: Int = 1, clickable: Boolean = true) =
    NodeRef(pkg, text, null, null, null, b, clickable = clickable, depth = depth)

  private class Ran(val done: List<Action>, val asked: List<String?>, val told: String)

  /** The owner says yes to every question. `clicks`: whether elements take a click by themselves. */
  private fun TestScope.ran(step: List<ToolCall>, vararg nodes: NodeRef, clicks: Boolean = true): Ran {
    val root = button(null, Bounds(0, 0, 1000, 2000), nodes[0].pkg, depth = 0, clickable = false)
    val all = listOf(root) + nodes
    val screen = Screen(root.pkg, "App", null, false, root.bounds, all, windows = all.map { it.pkg }.distinct().map { Area(it, root.bounds) })
    val phone = PagePhone({ screen }, { if (it is Action.Tap && !it.finger && !clicks) DeviceRules.NO_CLICK else "ok" })
    val model = Turns(step, finish("x"))
    val trust = TrustTable("com.haroon.deputy", mapOf("com.vault" to TrustLevel.BLOCKED))
    val p = Policy(trust::level, null, "com.haroon.deputy")
    val gates = Gates(now = { testScheduler.currentTime })
    val asked = mutableListOf<String?>()
    val loop = AgentLoop(
      "r1", LivePhone(phone), model, gates, p, Guard(Caps(), Prices(1.0, 0.1, 2.0), { 0L }, 0.0), ObservationBuilder(p, "Deputy"), "SYSTEM",
      { if (it is RunEvent.GateOpened) { asked += it.gate.target; launch { gates.resolve(it.gate.id, approve = true, text = null) } } },
      code = { RUN_CODE }, showStart = true, now = { testScheduler.currentTime },
    )
    launch { loop.run("t") }
    advanceUntilIdle()
    return Ran(phone.performed, asked, model.seen.getOrElse(1) { "" })
  }

  private fun refused(what: String, r: Ran) {
    assertEquals(what, emptyList<Action>(), r.done)
    assertTrue("$what: ${r.told}", r.told.contains("denied"))
  }

  private fun asks(what: String, label: String, r: Ran) = assertEquals(what, listOf<String?>(label), r.asked)

  private fun goesOn(what: String, r: Ran) = assertEquals(what, emptyList<String?>() to 1, r.asked to r.done.size)

  @Test fun aPointIsJudgedByEverythingThatLiesThere() = runTest {
    val statement = button("Statement", pkg = bank)
    goesOn("alone", ran(point, statement))
    for (size in listOf(small, large)) {
      val pay = button("Pay now", size, bank)
      refused("over it, $size", ran(point, statement, pay))
      refused("under it, $size", ran(point, pay, statement))
      asks("in a standard app, $size", "Send", ran(point, button("Archive"), button("Send", size)))
    }
    asks("two that need a yes are both named", "Send or Delete chat", ran(point, button("Send"), button("Delete chat", large)))
    goesOn("two that need none", ran(point, button("Archive"), button("Mute", large)))
    goesOn("one that is not drawn", ran(point, button("Archive"), button("Send", large).copy(visible = false)))
    goesOn("one that lies beside it", ran(point, button("Archive"), button("Send", Bounds(0, 1200, 1000, 1300))))
    refused("a slider, which a finger sets", ran(point, statement, button(null, large, bank, clickable = false).copy(adjusts = true)))
  }

  @Test fun aLayerWithoutANameAsksOnlyWhenWhatWasMeantHasNoneEither() = runTest {
    val map = button(null, large)
    goesOn("a map under it", ran(point, map, button("Archive")))
    goesOn("a video over it", ran(point, button("Archive"), map))
    refused("in a look-only app it may be the button that pays", ran(point, button("Statement", pkg = bank), button(null, large, bank)))
    asks("what was meant still asks, under its own name", "Send", ran(point, button("Send"), map))
    assertEquals("nothing there has a name", listOf<String?>(null), ran(point, button(null), map).asked)
    refused("nor in a look-only app", ran(point, button(null, pkg = bank), button("Statement", large, bank)))
    refused("a blocked app's", ran(point, button("Archive"), button(null, large, "com.vault", depth = 0)))
  }

  @Test fun everyWindowThatHoldsThePointCounts() = runTest {
    refused("a blocked app's", ran(point, button("Archive"), button("Copy code", large, "com.vault", depth = 0)))
    refused("Deputy's own", ran(point, button("Archive"), button("Run", large, "com.haroon.deputy", depth = 0)))
    asks("a shop's", "Buy now", ran(point, button("Archive"), button("Buy now", large, "com.shop", depth = 0)))
  }

  @Test fun whatAButtonLiesInIsUnderIt() = runTest {
    goesOn("a card that says Delete holds the button", ran(point, button("Delete chat", large), button("Open", depth = 2)))
    asks("the card itself, beside its button", "Delete chat", ran(point, button("Delete chat", large), button("Open", Bounds(0, 1200, 1000, 1300), depth = 2)))
    asks("a text in it stands for the card", "Delete chat", ran(point, button("Delete chat", large), button("2 chats", depth = 2, clickable = false)))
  }

  @Test fun aLongPressGoesToWhateverLiesInTheMiddle() = runTest {
    val hold = turn("long_press", """{"index":1}""")
    goesOn("alone", ran(hold, button("Archive")))
    asks("something larger over it", "Delete chat", ran(hold, button("Archive"), button("Delete chat", large)))
    asks("a button in the middle of a card", "Delete chat", ran(hold, button("Archive", large), button("Delete chat", Bounds(400, 1100, 600, 1200), depth = 2)))
  }

  @Test fun aTapThatNeedsAFingerIsJudgedLikeOne() = runTest {
    val tap = turn("tap", """{"index":1}""")
    val covered = arrayOf(button("Archive"), button("Send", large))
    goesOn("a click goes to the element itself, whatever lies there", ran(tap, *covered))
    assertEquals("no click and nothing in the way", listOf<Action>(Action.Tap(1), Action.Tap(1, finger = true)), ran(tap, button("Archive"), clicks = false).done)
    val r = ran(tap, *covered, clicks = false)
    assertEquals("no click and Send could be on top", setOf<Action>(Action.Tap(1)), r.done.toSet())
    assertTrue(r.told, r.told.contains("stale_screen"))
    assertEquals("one that can't be clicked gets the finger at once", listOf<Action>(Action.Tap(1, finger = true)), ran(tap, button("Archive", clickable = false), clicks = false).done)
    asks("a text that takes no click at all", "Send", ran(tap, button("Archive", clickable = false), button("Send", large)))
  }
}
