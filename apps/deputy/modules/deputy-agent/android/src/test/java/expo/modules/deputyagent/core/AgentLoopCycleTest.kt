package expo.modules.deputyagent.core

import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.put
import org.junit.Assert.assertEquals
import org.junit.Test

/** Wave 14: a run that goes back and forth between two screens stops instead of spending its whole step limit. */
class AgentLoopCycleTest {
  private fun node(text: String, y: Int) = NodeRef("com.shop", text, null, null, null, Bounds(0, y, 1000, y + 100), clickable = true)

  private fun page(title: String) = Screen(
    "com.shop", "Shop", title, false, Bounds(0, 0, 1000, 2000),
    listOf(node(title, 100), node("Item one", 300), node("Item two", 500), node("Details", 700), node("Back", 900)),
  )

  private val list = page("List")
  private val details = page("Item")

  private class Phone(var screen: Screen, val next: (Action, Screen) -> Screen) : Device {
    val performed = mutableListOf<Action>()
    override suspend fun foregroundPkg() = screen.pkg
    override fun read() = screen
    override suspend fun screenshot(): String? = null
    override fun resolveApp(name: String) = emptyList<Pair<String, String>>()
    override fun resolveLink(url: String): String? = null
    override fun resolveClock(): String? = null
    override fun resolveGallery(): String? = null
    override fun info() = ""
    override fun contacts(name: String) = ""
    override fun resolveContacts(): String? = null
    override suspend fun fresh(target: NodeRef) = screen.fresh(target)
    override suspend fun perform(action: Action, target: NodeRef?) = "Done.".also { performed += action; screen = next(action, screen) }
    override suspend fun settle() = Unit
    override fun newPhotos(sinceMs: Long) = emptyList<String>()
  }

  private class Script(val turns: () -> List<ToolCall>?) : LlmProvider {
    var calls = 0
    override suspend fun step(history: List<Msg>, tools: List<ToolSpec>): ModelTurn {
      calls++
      val c = turns() ?: awaitCancellation()
      return ModelTurn(Msg("assistant", buildJsonObject { put("role", "assistant") }), c, Usage(100, 0, 10), null)
    }
  }

  private fun call(name: String, args: String) = listOf(ToolCall("c", name, Json.parseToJsonElement(args).jsonObject))

  private suspend fun run(device: Phone, script: Script): RunResult {
    val policy = Policy({ TrustLevel.STANDARD }, null, "com.haroon.deputy")
    return AgentLoop(
      "r1", device, script, Gates(now = { 0L }), policy, Guard(Caps(maxSteps = 30), Prices(1.0, 0.1, 2.0), { 0L }, 0.0),
      ObservationBuilder(policy, "Deputy"), "SYSTEM", {}, images = false, code = { "00112233445566778899aabbccddeeff" }, showStart = true, now = { 0L },
    ).run("t")
  }

  // Tap "Details" on the list opens the item; Back on the item returns to the list.
  private fun shop() = Phone(list) { a, s -> if (a == Action.Tap(3) && s == list) details else if (a == Action.Press(Button.BACK)) list else s }

  @Test fun openingAndClosingTheSamePageThreeTimesEndsTheRun() = runTest {
    val device = shop()
    var n = 0
    val script = Script { if (n++ % 2 == 0) call("tap", """{"index":3}""") else call("press", """{"button":"back"}""") }
    assertEquals(RunResult(RunStatus.FAILED, "Deputy was going back and forth and stopped."), run(device, script))
    assertEquals("the sixth step is caught before it runs", 5, device.performed.size)
    assertEquals(6, script.calls)
  }

  @Test fun twoRoundTripsThenSomethingNewKeepsGoing() = runTest {
    val device = shop()
    val turns = ArrayDeque(
      listOf(
        call("tap", """{"index":3}"""), call("press", """{"button":"back"}"""), call("tap", """{"index":3}"""), call("press", """{"button":"back"}"""),
        call("tap", """{"index":1}"""), call("finish", """{"status":"done","summary":"ok"}"""),
      ),
    )
    assertEquals(RunResult(RunStatus.DONE, "ok"), run(device, Script { turns.removeFirstOrNull() }))
    assertEquals(5, device.performed.size)
  }

  @Test fun aRoundTripThatChangesThePageEachTimeIsNotACycle() = runTest {
    var page = 0
    val device = Phone(list) { a, s -> if (a == Action.Tap(3) && s.title?.startsWith("List") == true) details else if (a == Action.Press(Button.BACK)) page("List ${++page}") else s }
    var n = 0
    val script = Script { if (n >= 12) call("finish", """{"status":"done","summary":"ok"}""") else if (n++ % 2 == 0) call("tap", """{"index":3}""") else call("press", """{"button":"back"}""") }
    assertEquals(RunResult(RunStatus.DONE, "ok"), run(device, script))
  }
}
