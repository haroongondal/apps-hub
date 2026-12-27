package expo.modules.deputyagent.core

import java.security.SecureRandom
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.withTimeoutOrNull

enum class GateKind { CONFIRM, QUESTION }

data class Gate(
  val id: String,
  val runId: String,
  val kind: GateKind,
  val app: String,
  val action: String,
  val target: String?,
  val draftText: String?,
  val reason: String?,
  val options: List<String>,
  val expiresAt: Long,
  /** All of what will be done, worked out by Deputy's own code and never cut: an event's day, times and calendar. */
  val details: String? = null,
)

data class Answer(val approved: Boolean, val text: String?)

/** Safety rule 5 (SPEC §8.3): one pending gate; its id is accepted once, only while its run waits and before it expires. */
class Gates(private val now: () -> Long, private val onChange: () -> Unit = {}) {
  private var waiting: Pair<Gate, CompletableDeferred<Answer>>? = null
  private val random = SecureRandom()

  @Synchronized
  fun open(
    runId: String,
    kind: GateKind,
    app: String,
    action: String,
    target: String? = null,
    draftText: String? = null,
    reason: String? = null,
    options: List<String> = emptyList(),
    details: String? = null,
  ): Gate {
    waiting?.second?.cancel()
    val id = ByteArray(16).also(random::nextBytes).joinToString("") { "%02x".format(it) }
    val gate = Gate(id, runId, kind, app, action, target, draftText?.let { if (it.length > 200) it.take(199) + "…" else it }, reason, options.take(3), now() + TIMEOUT_MS, details)
    waiting = gate to CompletableDeferred()
    runCatching(onChange) // a gate opened: Halo re-reads what is waiting
    return gate
  }

  @Synchronized
  fun pending(): Gate? = waiting?.takeIf { !it.second.isCompleted }?.first

  @Synchronized
  fun resolve(gateId: String, approve: Boolean, text: String?): Boolean {
    val (gate, answer) = waiting ?: return false
    if (gate.id != gateId || now() >= gate.expiresAt) return false
    // FR-7: a question's answer is text only and never counts as approval.
    return answer.complete(Answer(approved = approve && gate.kind == GateKind.CONFIRM, text = text))
  }

  suspend fun await(gate: Gate): Answer? {
    val answer = synchronized(this) { waiting?.takeIf { it.first.id == gate.id }?.second } ?: return null
    try {
      return withTimeoutOrNull(gate.expiresAt - now()) { answer.await() }
    } finally {
      val closed = synchronized(this) { (waiting?.first?.id == gate.id).also { if (it) waiting = null } }
      if (closed) runCatching(onChange) // answered, expired or cancelled
    }
  }

  companion object {
    const val TIMEOUT_MS = 5 * 60_000L
  }
}

object GateCopy {
  // About two lines beside the buttons in the notification's collapsed row.
  private const val ROW_MAX = 32

  fun what(g: Gate) = "${g.action}${g.target?.let { " \"$it\"" }.orEmpty()} in ${g.app}"

  /** An event's lines: the shade cuts long text and every app with notification access reads it, so they are shown and approved in Deputy and on its card only. */
  const val IN_DEPUTY = "Open Deputy to read and approve"

  /** What the approval's notification says when opened up. */
  fun notice(g: Gate) = if (g.details == null) full(g) else IN_DEPUTY

  /** Everything the owner approves: the step, the message it carries and the model's reason. */
  fun full(g: Gate) = listOfNotNull(what(g), g.details, g.draftText?.let { "Text: $it" }, g.reason?.let { "Deputy says: $it" }).joinToString("\n")

  /** The collapsed row's text, and whether it may offer Approve: only when all of it fits, so a cut message or link is never approved. */
  fun row(g: Gate): Pair<String, Boolean> {
    if (g.details != null) return IN_DEPUTY to false
    val text = what(g) + g.draftText?.let { ": \"$it\"" }.orEmpty()
    return text to (text.length <= ROW_MAX)
  }
}
