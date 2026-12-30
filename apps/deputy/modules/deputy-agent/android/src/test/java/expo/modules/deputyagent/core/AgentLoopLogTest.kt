package expo.modules.deputyagent.core

import java.util.Locale
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.put
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** Wave 14: what a step writes to the run log. */
class AgentLoopLogTest {
  private val self = "com.haroon.deputy"

  private class Phone(val screen: Screen) : Device {
    val performed = mutableListOf<Action>()
    override suspend fun foregroundPkg() = screen.pkg
    override fun read() = screen
    override suspend fun screenshot(): String? = null
    override fun resolveApp(name: String) = emptyList<Pair<String, String>>()
    override fun resolveLink(url: String): String? = null
    override fun resolveClock() = "com.clock"
    override fun resolveGallery(): String? = null
    override fun info() = ""
    override fun contacts(name: String) = ""
    override fun resolveContacts(): String? = null
    override suspend fun fresh(target: NodeRef) = screen.fresh(target)
    override suspend fun perform(action: Action, target: NodeRef?) = "ok".also { performed += action }
    override suspend fun settle() = Unit
    override fun newPhotos(sinceMs: Long) = emptyList<String>()
  }

  private class Script(vararg turns: List<ToolCall>) : LlmProvider {
    val queue = ArrayDeque(turns.toList())
    override suspend fun step(history: List<Msg>, tools: List<ToolSpec>): ModelTurn {
      val calls = queue.removeFirstOrNull() ?: awaitCancellation()
      return ModelTurn(Msg("assistant", buildJsonObject { put("role", "assistant") }), calls, Usage(1_000, 0, 100), null)
    }
  }

  private fun call(name: String, args: String) = listOf(ToolCall("c-$name", name, Json.parseToJsonElement(args).jsonObject))

  private fun node(text: String, y: Int) = NodeRef("com.chat", text, null, null, null, Bounds(0, y, 1000, y + 100), clickable = true)

  private suspend fun steps(screen: Screen, vararg turns: List<ToolCall>): List<RunEvent.Step> {
    val policy = Policy({ TrustLevel.STANDARD }, null, self)
    val events = mutableListOf<RunEvent>()
    val loop = AgentLoop(
      "r1", Phone(screen), Script(*turns, call("finish", """{"status":"done","summary":"x"}""")), Gates(now = { 0L }), policy,
      Guard(Caps(), Prices(1.0, 0.1, 2.0), { 0L }, 0.0), ObservationBuilder(policy, "Deputy"), "SYSTEM", events::add, images = false,
      code = { "00112233445566778899aabbccddeeff" }, showStart = true, now = { 0L },
    )
    loop.run("t")
    return events.filterIsInstance<RunEvent.Step>()
  }

  private val chat = Screen(
    "com.chat", "Chat", null, false, Bounds(0, 0, 1000, 2000),
    listOf(node("Ali", 100), node("Sara", 300), node("Home", 500), node("Work", 700), node("Mum", 900)),
  )

  @Test fun anAlarmStepIsLoggedWithWesternDigitsOnAnArabicPhone() = runTest {
    val before = Locale.getDefault()
    Locale.setDefault(Locale.forLanguageTag("ar-EG"))
    try {
      assertEquals("Set an alarm for 07:30", steps(chat, call("set_alarm", """{"hour":7,"minute":30}""")).single().action)
    } finally {
      Locale.setDefault(before)
    }
  }

  @Test fun aTappedMessagesWholeTextNeverGoesIntoTheRunLog() = runTest {
    val letter = "Dear Ali, " + "the account number is 0300-1234567 and the PIN we agreed on is 4321. ".repeat(40)
    val screen = chat.copy(nodes = chat.nodes + node(letter, 1100))
    val action = steps(screen, call("tap", """{"index":5}""")).first().action
    assertTrue(action, action.startsWith("Tap \"Dear Ali, the account"))
    assertTrue(action, action.length <= 100)
    assertFalse(action, action.contains("4321"))
  }
}
