package expo.modules.deputyagent.core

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

/** Wave 14: the run log says a contact was looked up and how many matched, never who or their number. */
class AgentLoopContactsLogTest {
  private val chat = Screen(
    "com.chat", "Chat", null, false, Bounds(0, 0, 1000, 2000),
    listOf("Ali", "Sara", "Home", "Work", "Mum").mapIndexed { i, t -> NodeRef("com.chat", t, null, null, null, Bounds(0, i * 200, 1000, i * 200 + 100), clickable = true) },
  )

  private class Phone(val screen: Screen, val found: String, val contactsApp: String? = "com.contacts") : Device {
    override suspend fun foregroundPkg() = screen.pkg
    override fun read() = screen
    override suspend fun screenshot(): String? = null
    override fun resolveApp(name: String) = emptyList<Pair<String, String>>()
    override fun resolveLink(url: String): String? = null
    override fun resolveClock(): String? = null
    override fun resolveGallery(): String? = null
    override fun info() = ""
    override fun contacts(name: String) = found
    override fun resolveContacts() = contactsApp
    override suspend fun fresh(target: NodeRef) = screen.fresh(target)
    override suspend fun perform(action: Action, target: NodeRef?) = "ok"
    override suspend fun settle() = Unit
    override fun newPhotos(sinceMs: Long) = emptyList<String>()
  }

  private class Script(vararg turns: List<ToolCall>) : LlmProvider {
    val queue = ArrayDeque(turns.toList())
    val seen = mutableListOf<String>()
    override suspend fun step(history: List<Msg>, tools: List<ToolSpec>): ModelTurn {
      seen += history.joinToString("\n") { it.json.toString() }
      val calls = queue.removeFirstOrNull() ?: awaitCancellation()
      return ModelTurn(Msg("assistant", buildJsonObject { put("role", "assistant") }), calls, Usage(100, 0, 10), null)
    }
  }

  private fun call(name: String, args: String) = listOf(ToolCall("c-$name", name, Json.parseToJsonElement(args).jsonObject))

  private suspend fun lookUp(found: String, allowed: Set<String>? = null): Pair<RunEvent.Step, Script> {
    val policy = Policy({ TrustLevel.STANDARD }, allowed, "com.haroon.deputy")
    val events = mutableListOf<RunEvent>()
    val script = Script(call("find_contact", """{"name":"Sara"}"""), call("finish", """{"status":"done","summary":"x"}"""))
    AgentLoop(
      "r1", Phone(chat, found), script, Gates(now = { 0L }), policy, Guard(Caps(), Prices(1.0, 0.1, 2.0), { 0L }, 0.0),
      ObservationBuilder(policy, "Deputy"), "SYSTEM", events::add, images = false, code = { "00112233445566778899aabbccddeeff" }, showStart = true, now = { 0L },
    ).run("t")
    return events.filterIsInstance<RunEvent.Step>().single() to script
  }

  @Test fun matchesAreLoggedAsACountWhileTheModelStillGetsTheNumbers() = runTest {
    val (one, script) = lookUp("Sara Khan: +923001234567")
    assertEquals("Find a contact" to "Found 1 contact.", one.action to one.result)
    assertTrue(script.seen[1].contains("Sara Khan: +923001234567"))
    val (two, _) = lookUp("Sara Khan: +923001234567\nSara Ahmed: +923331112222")
    assertEquals("Found 2 contacts.", two.result)
  }

  @Test fun noMatchNeverLogsTheNameAskedFor() = runTest {
    val (step, _) = lookUp("No contact matches Sara.")
    assertEquals("No contact found.", step.result)
    assertFalse(step.action.contains("Sara"))
  }

  @Test fun aRefusedLookupLogsNoName() = runTest {
    val (step, _) = lookUp("Sara Khan: +923001234567", allowed = setOf("com.chat"))
    assertEquals("deny", step.verdict)
    assertFalse(step.action + step.result, (step.action + step.result).contains("Sara") || (step.action + step.result).contains("+92"))
  }

  @Test fun aReasonWithNoContactInItIsLoggedAsItIs() = runTest {
    val reason = "Deputy may not read contacts. The owner can allow it in Deputy's Settings, under Setup."
    assertEquals(reason, lookUp(reason).first.result)
  }
}
