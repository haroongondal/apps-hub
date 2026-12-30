package expo.modules.deputyagent.core

import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.delay
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.put

internal const val RUN_CODE = "00112233445566778899aabbccddeeff"

internal fun item(text: String?, pkg: String, y: Int, clickable: Boolean = true, depth: Int = 0) =
  NodeRef(pkg, text, null, null, null, Bounds(0, y, 1000, y + 40), clickable = clickable, depth = depth)

internal fun page(pkg: String, app: String, vararg labels: String) =
  Screen(
    pkg, app, null, false, Bounds(0, 0, 1000, 2000), labels.mapIndexed { i, l -> item(l, pkg, 100 + i * 60) }, windows = listOf(Area(pkg, Bounds(0, 0, 1000, 2000))),
  )

/** A phone whose screen is worked out on every read, so a page can fill in while Deputy waits. */
internal class PagePhone(var screen: () -> Screen, val reply: (Action) -> String = { if (it is Action.OpenApp || it is Action.OpenLink || it is Action.OpenSettings) "Opened it." else "ok" }, var onAction: PagePhone.(Action) -> Unit = {}) : Device {
  val performed = mutableListOf<Action>()
  var shots = 0
  override suspend fun foregroundPkg() = screen().pkg
  override fun read() = screen()
  override suspend fun screenshot(): String? = "IMG".also { shots++ }
  override fun resolveApp(name: String) = listOf("com.shop" to "Shop", "com.telco" to "Telco", "com.private" to "Private").filter { it.second == name }
  override fun resolveLink(url: String): String? = null
  override fun resolveClock() = "com.clock"
  override fun resolveGallery(): String? = null
  override fun info() = "Next alarm 07:30"
  override fun contacts(name: String) = "No contact matches $name."
  override fun resolveContacts() = "com.contacts"
  override suspend fun fresh(target: NodeRef) = screen().fresh(target)
  override suspend fun perform(action: Action, target: NodeRef?): String {
    performed += action
    onAction(action)
    return reply(action)
  }
  override suspend fun settle() = Unit
  override fun newPhotos(sinceMs: Long) = emptyList<String>()
}

/** What DeviceAdapter.fresh gives, worked out from this screen. */
internal fun Screen.fresh(target: NodeRef): List<NodeRef>? =
  DeviceRules.find(nodes, target)?.let { i -> listOf(nodes[i]) + nodes.drop(i + 1).takeWhile { it.depth > nodes[i].depth } }

/**
 * Finds what to press by the rule DeviceAdapter uses (DeviceRules.live), and tells which elements of the screen that were.
 * `atPress`: what the screen shows by the time of the press, when a read out of Android's memory doesn't tell yet: only `fresh` and the read after it do.
 */
internal class LivePhone(val phone: PagePhone) : Device by phone {
  private var last = phone.screen()
  var atPress: Screen? = null
  val pressed = mutableListOf<NodeRef>()
  private var anew = false
  private fun screen() = atPress ?: phone.screen()
  override fun read() = (if (anew) screen() else phone.screen()).also { last = it; anew = false }
  override suspend fun fresh(target: NodeRef) = screen().fresh(target).also { anew = true }
  override suspend fun perform(action: Action, target: NodeRef?): String {
    anew = false
    if (target != null) {
      val i = DeviceRules.live(action, target, last.nodes, last.apps, { screen().also { last = it }.nodes }) { screen().nodes.getOrNull(it) } ?: return "stale_screen: that element changed"
      pressed += last.nodes[i]
    }
    return phone.perform(action, target)
  }
}

/** The model's replies in order, each after `thinkMs`; `seen` is what the AI provider was sent. */
internal class Turns(vararg turns: List<ToolCall>, private val thinkMs: Long = 0) : LlmProvider {
  private val queue = ArrayDeque(turns.toList())
  val seen = mutableListOf<String>()
  val tools = mutableListOf<List<String>>()
  override suspend fun step(history: List<Msg>, tools: List<ToolSpec>): ModelTurn {
    seen += history.joinToString("\n") { it.json.toString() }
    this.tools += tools.map { it.name }
    delay(thinkMs)
    val calls = queue.removeFirstOrNull() ?: awaitCancellation()
    return ModelTurn(Msg("assistant", buildJsonObject { put("role", "assistant") }), calls, Usage(1_000, 0, 100), null)
  }
}

internal fun turn(name: String, args: String = "{}") = listOf(ToolCall("c-$name", name, Json.parseToJsonElement(args).jsonObject))

internal fun finish(summary: String) = turn("finish", """{"status":"done","summary":"$summary"}""")
