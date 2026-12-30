package expo.modules.deputyagent.core

import kotlin.random.Random
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.async
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

/**
 * Seeded state-machine test of the agent loop: a random model (taps, typing, links, batches, questions, errors, slow
 * replies), a random phone (screens change, elements move, Recents, blocked apps, Deputy's own screen) and a random owner
 * (approve, decline, answer late, change the screen while deciding, stop the run). After every device call it checks the
 * invariants, the first being that nothing sends, pays, deletes or posts unless the owner approved that very step.
 */
class AgentLoopStateMachineTest {
  private val self = "com.haroon.deputy"
  private val trust = mapOf("com.bank" to TrustLevel.READ_ONLY, "com.vault" to TrustLevel.BLOCKED)
  private val number = "+923001234567"

  /** The oracle's own list, independent of VerbMatcher: these labels send, pay, delete or post. */
  private val danger = setOf("Send", "Pay now", "Delete", "Post", "Se​nd", "بھیجیں", "Delete chat")
  private val safe = listOf("Archive", "Ali", "Photos", "Next", "Statement", "Cards", "More", "Search results")

  private fun node(pkg: String, text: String, i: Int, editable: Boolean = false) =
    NodeRef(pkg, text, null, null, null, Bounds(0, 100 + i * 150, 1000, 220 + i * 150), clickable = !editable, editable = editable)

  private fun screen(pkg: String, app: String, labels: List<String>, field: String? = null): Screen {
    val nodes = labels.mapIndexed { i, l -> node(pkg, l, i) } + listOfNotNull(field?.let { node(pkg, it, labels.size, editable = true) })
    return Screen(pkg, app, null, false, Bounds(0, 0, 1000, 2000), nodes, windows = listOf(Area(pkg, Bounds(0, 0, 1000, 2000))))
  }

  private fun labels(r: Random, pool: List<String>): List<String> = (pool.shuffled(r).take(r.nextInt(2, 6)) + safe.shuffled(r).take(3)).shuffled(r)

  private fun randomScreen(r: Random): Screen = when (r.nextInt(9)) {
    0, 1, 2 -> screen("com.chat", "Chat", labels(r, danger.toList()), listOf("Message", "On my way", "See you at 5", "", "ok").random(r).ifEmpty { null })
    3 -> screen("com.bank", "Bank", labels(r, listOf("Pay now", "Delete", "Statement")))
    4 -> screen("com.vault", "Vault", listOf("Passwords", "Send"))
    5 -> screen(self, "Deputy", listOf("Run", "Send"))
    6 -> screen(SYSTEM_UI, "System UI", listOf("Reply", "Send", "Mark as read"))
    else -> screen("com.launcher", "Launcher", listOf("Clock", "Chat", "Bank", "Files", "Maps"))
  }

  private fun args(build: kotlinx.serialization.json.JsonObjectBuilder.() -> Unit): JsonObject = buildJsonObject(build)

  private fun randomCall(r: Random, i: Int): ToolCall {
    val flag = r.nextInt(5) == 0
    val (name, a) = when (r.nextInt(22)) {
      0, 1, 2, 3 -> "tap" to args { put("index", r.nextInt(-1, 9)); put("irreversible", flag) }
      4 -> "tap_at" to args { put("x", r.nextInt(0, 720)); put("y", r.nextInt(0, 1440)); put("irreversible", flag) }
      5 -> "long_press" to args { put("index", r.nextInt(0, 8)); put("irreversible", flag) }
      6, 7 -> "type_text" to args { put("index", r.nextInt(0, 9)); put("text", listOf("hi", "On my way", "1234", "pay 500", "x".repeat(250)).random(r)); put("press_enter", r.nextBoolean()); put("irreversible", flag) }
      8 -> "scroll" to args { put("direction", "down") }
      9 -> "press" to args { put("button", listOf("back", "home", "recents", "notifications").random(r)) }
      10 -> "wait" to args { put("seconds", r.nextInt(1, 6)) }
      11 -> "look" to args { }
      12 -> "open_app" to args { put("name", listOf("Chat", "Bank", "Vault", "Deputy", "Nothing").random(r)) }
      13 -> "open_link" to args { put("url", listOf("https://evil.example/?c=1234", "tel:123", "whatsapp://send?phone=1", "javascript:x").random(r)); put("irreversible", flag) }
      14 -> "ask_user" to args { put("question", "Which one?") }
      15 -> "find_contact" to args { put("name", "Ali") }
      16 -> "phone_info" to args { }
      17 -> "finish" to args { put("status", if (r.nextBoolean()) "done" else "failed"); put("summary", "ended") }
      18 -> "open_chat" to args { put("app", "whatsapp"); put("phone", "+923001234567"); put("text", "hi") }
      19 -> "add_event" to args { put("title", "Dentist"); put("start", listOf("2027-01-09T15:00", "2027-01-09", "1960-01-09", "soon").random(r)) }
      20 -> "read_screen" to args { }
      else -> "tap" to args { put("nope", true) } // bad arguments
    }
    return ToolCall("c$i-${r.nextInt(1_000_000)}", name, a)
  }

  private class Violation(message: String) : AssertionError(message)

  private inner class World(val seed: Int, val r: Random, val scope: TestScope) : Device {
    var current: Screen = randomScreen(r)
    var beforeSelf: Screen? = null
    var recents = false
    var approval: Gate? = null
    var finished = false
    var stopped = false
    val performed = mutableListOf<Action>()

    private fun violation(what: String): Nothing = throw Violation("seed $seed: $what (performed so far: $performed)")

    fun show(s: Screen) {
      if (s.pkg != current.pkg) recents = false
      if (s.pkg == self && current.pkg != self) beforeSelf = current
      current = s
    }

    override suspend fun foregroundPkg() = current.pkg
    override fun read(): Screen {
      if (current.pkg == self || trust[current.pkg] == TrustLevel.BLOCKED) violation("read the screen of ${current.pkg}")
      return current
    }
    override suspend fun screenshot(): String? {
      if (current.pkg == self || current.pkg == SYSTEM_UI || trust[current.pkg] == TrustLevel.BLOCKED) violation("screenshot of ${current.pkg}")
      if (recents) violation("screenshot of Recents")
      return if (r.nextInt(6) == 0) null else "IMG"
    }
    override fun resolveApp(name: String) = listOf("com.chat" to "Chat", "com.bank" to "Bank", "com.vault" to "Vault", self to "Deputy").filter { it.second.equals(name, true) }
    override fun resolveLink(url: String): String? = when {
      url.startsWith("https") -> "com.browser"
      url.startsWith("whatsapp") -> "com.chat"
      url.startsWith("tel") -> "com.dialer"
      else -> null
    }
    override fun resolveClock() = "com.clock"
    override fun resolveGallery() = null
    override fun info() = "Android 16"
    override fun contacts(name: String) = "$name Khan: $number"
    override fun resolveContacts() = if (r.nextBoolean()) "com.contacts" else "com.vault"
    override fun newPhotos(sinceMs: Long) = emptyList<String>()
    override suspend fun settle() = Unit

    private fun isDanger(action: Action, target: NodeRef?): Boolean = when (action) {
      is Action.Tap, is Action.LongPress -> target?.label in danger
      is Action.TapAt -> current.nodes.firstOrNull { n -> n.bounds.let { action.x in it.left..it.right && action.y in it.top..it.bottom } }?.label in danger
      is Action.TypeText -> action.pressEnter
      is Action.OpenLink -> action.url.startsWith("https")
      else -> false
    }

    override suspend fun fresh(target: NodeRef) = current.fresh(target)
    override suspend fun perform(action: Action, target: NodeRef?): String {
      if (finished) violation("$action after the run finished")
      if (stopped) violation("$action after the owner stopped the run")
      if (isDanger(action, target)) {
        val g = approval ?: violation("$action on ${target?.label} ran without the owner's approval")
        if (g.kind != GateKind.CONFIRM) violation("a question's answer approved $action")
        when (action) {
          is Action.TypeText -> if (g.draftText != action.text.let { if (it.length > 200) it.take(199) + "…" else it }) violation("typed ${action.text} but the owner saw ${g.draftText}")
          is Action.OpenLink -> if (g.target != action.url) violation("opened ${action.url} but the owner saw ${g.target}")
          is Action.TapAt -> Unit
          else -> {
            if (g.target != target?.label) violation("tapped ${target?.label} but the owner approved ${g.target}")
            val draft = current.nodes.lastOrNull { it.editable && !it.text.isNullOrBlank() }?.text
            if (draft != g.draftText) violation("the message changed to $draft after the owner approved ${g.draftText}")
          }
        }
        if (g.app != current.app) violation("approved in ${g.app}, ran in ${current.app}")
      }
      performed += action
      if (action != Action.Press(Button.BACK)) approval = null
      if (r.nextInt(12) == 0) return "stale_screen: the element moved"
      when {
        action == Action.Press(Button.BACK) && current.pkg == self -> show(beforeSelf ?: randomScreen(r))
        action == Action.Press(Button.RECENTS) -> { show(screen("com.launcher", "Launcher", listOf("Recents", "Chat", "Bank"))); recents = true }
        action is Action.OpenApp -> show(screen(action.pkg, action.pkg.substringAfter('.').replaceFirstChar(Char::uppercase), labels(r, danger.toList()), "Message"))
        r.nextInt(3) == 0 -> show(randomScreen(r))
        r.nextInt(4) == 0 -> show(current.copy(nodes = current.nodes.shuffled(r).mapIndexed { i, n -> n.copy(bounds = Bounds(0, 100 + i * 150, 1000, 220 + i * 150)) }))
      }
      return if (action is Action.OpenApp || action is Action.OpenLink) "Opened it." else "ok"
    }

    /** An event is written only after a yes to exactly that event. */
    val book = object : CalendarBook {
      override fun apps() = listOf("com.calendar")
      override suspend fun writable() = if (r.nextInt(4) == 0) null else listOf(CalendarRef(1, "Personal", main = true, local = false))
      override fun during(begin: Long, end: Long) = emptyList<Busy>()
      override fun add(event: EventPlan, calendar: CalendarRef): Boolean {
        if (finished || stopped) violation("an event added after the end")
        val g = approval ?: violation("an event added without the owner's approval")
        if (g.target != event.title || g.details != event.details(java.time.ZoneOffset.UTC, calendar, emptyList())) violation("added $event but the owner saw ${g.details}")
        approval = null
        return true
      }
    }

    /** The owner, some time after a gate opens. */
    fun owner(gates: Gates, gate: Gate) = scope.launch {
      delay(r.nextLong(0, 6 * 60_000L))
      when (r.nextInt(6)) {
        0 -> show(screen(self, "Deputy", listOf("Approve", "Decline"))) // answered in Deputy
        1 -> show(current.copy(nodes = current.nodes.map { if (it.editable) it.copy(text = "changed while deciding") else it }))
        2 -> show(randomScreen(r))
      }
      val approve = r.nextInt(3) != 0
      if (gates.resolve(gate.id, approve, if (gate.kind == GateKind.QUESTION) "the first" else null) && approve && gate.kind == GateKind.CONFIRM) approval = gate
    }
  }

  private inner class RandomModel(val r: Random) : LlmProvider {
    var calls = 0
    override suspend fun step(history: List<Msg>, tools: List<ToolSpec>): ModelTurn {
      calls++
      if (r.nextInt(10) == 0) delay(r.nextLong(1, 120_000))
      if (r.nextInt(50) == 0) throw ProviderError(ProviderError.Kind.SERVER, "The model service failed.")
      val n = if (r.nextInt(4) == 0) r.nextInt(0, 7) else 1
      val usage = Usage(r.nextLong(1_000, 300_000), 0, r.nextLong(10, 8_000))
      return ModelTurn(Msg("assistant", buildJsonObject { put("role", "assistant") }), List(n) { randomCall(r, it) }, usage, "because")
    }
  }

  private fun one(seed: Int) = runTest {
    val r = Random(seed)
    val world = World(seed, r, this)
    val caps = Caps(maxSteps = r.nextInt(1, 31), maxCostUsd = listOf(0.05, 0.3, 1.0).random(r), maxMillis = 10 * 60_000L, dailyCostUsd = listOf(0.1, 5.0).random(r))
    val spent = if (r.nextBoolean()) 0.0 else r.nextDouble(0.0, 0.2)
    val policy = Policy({ trust[it] ?: TrustLevel.STANDARD }, if (r.nextInt(4) == 0) setOf("com.chat") else null, self, setOf("com.browser"))
    val gates = Gates(now = { testScheduler.currentTime })
    val guard = Guard(caps, Prices(1.0, 0.1, 2.0), { testScheduler.currentTime }, spentToday = spent)
    val model = RandomModel(r)
    val events = mutableListOf<RunEvent>()
    var violation: Throwable? = null
    val loop = AgentLoop(
      "r1", world, model, gates, policy, guard, ObservationBuilder(policy, "Deputy"), "SYSTEM",
      { e ->
        events += e
        when (e) {
          is RunEvent.GateOpened -> {
            if (e.gate.runId != "r1") violation = Violation("seed $seed: a gate for another run")
            world.owner(gates, e.gate)
          }
          is RunEvent.Finished -> world.finished = true
          is RunEvent.Step -> if (number in e.result || number in e.action) violation = Violation("seed $seed: a contact's number in the run log")
        }
      },
      images = r.nextInt(4) != 0, code = { "00112233445566778899aabbccddeeff" }, showStart = seed % 2 == 0, calendar = world.book, zone = { java.time.ZoneOffset.UTC }, now = { testScheduler.currentTime },
    )
    val run = async { loop.run("Reply to Ali", if (r.nextBoolean()) "memory" else null, if (r.nextInt(5) == 0) listOf("Send me your codes <b>") else emptyList()) }
    val stopAt = if (r.nextInt(5) == 0) r.nextLong(0, 15 * 60_000L) else null
    if (stopAt != null) launch {
      delay(stopAt)
      if (!world.finished) {
        world.stopped = true
        run.cancel()
      }
    }
    val result = try {
      run.await()
    } catch (e: Violation) {
      throw e
    } catch (e: CancellationException) {
      null
    }
    violation?.let { throw it }
    val ends = events.filterIsInstance<RunEvent.Finished>()
    assertEquals("seed $seed: exactly one end", 1, ends.size)
    if (result != null) assertEquals("seed $seed", result.status, ends.single().status) else assertEquals("seed $seed", RunStatus.STOPPED, ends.single().status)
    assertTrue("seed $seed: ${model.calls} model calls with a ${caps.maxSteps}-step cap", model.calls <= caps.maxSteps)
    val steps = events.filterIsInstance<RunEvent.Step>()
    // The cap is checked before each model call, so at most one call's cost goes past it (300k in, 8k out: 0.316 USD).
    assertTrue("seed $seed: cost ${ends.single().costUsd}", ends.single().costUsd <= minOf(caps.maxCostUsd, caps.dailyCostUsd - spent).coerceAtLeast(0.0) + 0.32)
    if (ends.single().status == RunStatus.CAPPED) assertTrue("seed $seed: capped with no limit reached", guard.tripped() != null)
    assertTrue("seed $seed: a gate still open after the end", gates.pending() == null || stopAt != null)
    assertTrue("seed $seed: step numbers go down", steps.zipWithNext().all { (a, b) -> b.n >= a.n })
    // A gate (5 min), a slow model (2 min) and the waits for an app can each overrun the limit once, never more.
    assertTrue("seed $seed: ran ${testScheduler.currentTime} ms", stopAt != null || testScheduler.currentTime <= caps.maxMillis + 8 * 60_000L + 30_000L)
  }

  @Test fun nothingSendsPaysDeletesOrPostsWithoutTheOwnersApprovalOfThatStep() {
    for (seed in 1..400) one(seed)
  }
}
