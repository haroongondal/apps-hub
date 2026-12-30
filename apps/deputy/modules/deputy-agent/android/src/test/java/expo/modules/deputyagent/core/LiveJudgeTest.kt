package expo.modules.deputyagent.core

import kotlinx.coroutines.launch
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** A row keeps its place while the words inside it change, so what a press would do is judged once more right before it. */
class LiveJudgeTest {
  private val chat = "com.chat"
  private val bank = "com.sample.bank" // look-only by its name

  private fun row(words: String, pkg: String = chat, y: Int = 1000) = listOf(
    NodeRef(pkg, null, null, null, null, Bounds(0, y, 1000, y + 100), clickable = true),
    NodeRef(pkg, words, null, null, null, Bounds(20, y + 20, 500, y + 80), depth = 1),
  )

  private fun screen(nodes: List<NodeRef>) = Screen(nodes[0].pkg, "App", null, false, Bounds(0, 0, 1000, 2000), nodes, windows = listOf(Area(nodes[0].pkg, Bounds(0, 0, 1000, 2000))))

  private class Ran(val pressed: List<NodeRef>, val done: List<Action>, val asked: List<String?>, val told: String)

  /** The model sees [seen] and gives [steps]; [then] shows by the time it answers, and [atPress] by the time of the press. The owner says yes to every question. */
  private fun TestScope.ran(steps: List<ToolCall>, seen: List<NodeRef>, then: List<NodeRef> = seen, atPress: List<NodeRef>? = null): Ran {
    val phone = PagePhone({ screen(seen) })
    val live = LivePhone(phone)
    val model = Turns(steps, finish("x"))
    val thinking = object : LlmProvider {
      override suspend fun step(history: List<Msg>, tools: List<ToolSpec>) = model.step(history, tools).also {
        phone.screen = { screen(then) }
        live.atPress = atPress?.let(::screen)
      }
    }
    val p = Policy(TrustTable("com.haroon.deputy", emptyMap())::level, null, "com.haroon.deputy")
    val gates = Gates(now = { testScheduler.currentTime })
    val asked = mutableListOf<String?>()
    val loop = AgentLoop(
      "r1", live, thinking, gates, p, Guard(Caps(), Prices(1.0, 0.1, 2.0), { 0L }, 0.0), ObservationBuilder(p, "Deputy"), "SYSTEM",
      { if (it is RunEvent.GateOpened) { asked += it.gate.target; launch { gates.resolve(it.gate.id, approve = true, text = null) } } },
      code = { RUN_CODE }, showStart = true, now = { testScheduler.currentTime },
    )
    launch { loop.run("t") }
    advanceUntilIdle()
    return Ran(live.pressed, phone.performed, asked, model.seen.getOrElse(1) { "" })
  }

  private fun notPressed(what: String, r: Ran) {
    assertEquals(what, emptyList<Action>(), r.done)
    assertTrue("$what: ${r.told}", r.told.contains("stale_screen"))
  }

  private val point = turn("tap_at", """{"x":360,"y":756}""") // 500, 1050 on the screen
  private val presses = listOf(turn("tap", """{"index":0}"""), turn("long_press", """{"index":0}"""), point)

  @Test fun aRowThatWouldNowNeedAYesOrANoIsNotPressed() = runTest {
    for (press in presses) {
      val name = press.single().name
      val r = ran(press, row("Mute"), row("Delete"))
      notPressed("$name: Mute became Delete", r)
      assertEquals("$name: and nobody was asked", emptyList<String?>(), r.asked)
      notPressed("$name: only at the press", ran(press, row("Mute"), atPress = row("Delete")))
    }
    for (press in listOf(presses[0], point)) {
      notPressed("${press.single().name}: a statement became a payment", ran(press, row("Statement", bank), row("Pay now", bank)))
      notPressed("${press.single().name}: a switch came into the row", ran(press, row("Statement", bank), row("Statement", bank).let { it + it[1].copy(text = null, checked = false) }))
    }
  }

  @Test fun aPriceOrATimeThatTicksInTheRowGoesOn() = runTest {
    for (press in presses) assertEquals(press.single().name, 1, ran(press, row("Ali, 2 min ago"), row("Ali, 3 min ago"), row("Ali, 4 min ago")).done.size)
    for (press in listOf(presses[0], point)) assertEquals(press.single().name, 1, ran(press, row("ABC 120.50", bank), row("ABC 120.60", bank), row("ABC 120.70", bank)).done.size)
  }

  @Test fun whatTheOwnerSaidYesToIsWhatIsPressed() = runTest {
    for (press in presses) {
      val name = press.single().name
      val same = ran(press, row("Send to Ali"))
      assertEquals(name, listOf<String?>("Send to Ali") to 1, same.asked to same.done.size)
      notPressed("$name: another action", ran(press, row("Send to Ali"), atPress = row("Delete chat")))
      notPressed("$name: the same action on somebody else", ran(press, row("Send to Ali"), atPress = row("Send to Sam")))
      notPressed("$name: one that needs no yes", ran(press, row("Send to Ali"), atPress = row("Mute")))
    }
  }

  @Test fun aFingerIsJudgedByWhatCameToLieThereMeanwhile() = runTest {
    val covered = row("Mute") + row("Delete")
    assertEquals("a click goes to the element itself", 1, ran(presses[0], row("Mute"), covered).done.size)
    for (press in presses.drop(1)) notPressed(press.single().name, ran(press, row("Mute"), covered))
  }

  @Test fun aRowThatMovedDownIsPressedWhereItIsNow() = runTest {
    val r = ran(presses[0], row("Mute"), row("Delete") + row("Mute", y = 1200))
    assertEquals(listOf(Bounds(0, 1200, 1000, 1300)), r.pressed.map { it.bounds })
  }

  @Test fun aLaterStepOfTheSameReplyIsJudgedAgainToo() = runTest {
    val two = presses[0] + turn("tap", """{"index":2}""")
    val r = ran(two, row("Open") + row("Mute", y = 1200), atPress = row("Open") + row("Delete", y = 1200))
    assertEquals(listOf(Bounds(0, 1000, 1000, 1100)), r.pressed.map { it.bounds })
    assertTrue(r.told, r.told.contains("stale_screen"))
  }
}
