package expo.modules.inflowcore.core

import kotlinx.serialization.json.JsonObject

/**
 * What an AI answer or search was made from: the ids of the saved messages in its requests, those of the messages behind the [payments] in them (a
 * payment's own id can come back after it is deleted, a message's never does), and whether they held health numbers. That
 * includes the sources of every earlier answer and search in those requests, all the way down, because it may repeat them. It goes to the AI again
 * only while all of it still may. [checked]: every number in the answer was in its request (AmountCheck's rule for payments).
 */
data class AskSources(val items: Set<Long>, val payments: Set<Long>, val health: Boolean, val checked: Boolean) {
  /** This, made with [other] in the request. */
  fun with(other: AskSources) = AskSources(items + other.items, payments + other.payments, health || other.health, checked)

  companion object {
    val NONE = AskSources(emptySet(), emptySet(), health = false, checked = false)
  }
}

/** What was searched for (Ask.planJson), in the AI's words, and what it had read when it chose them. */
class AskSearch(val json: JsonObject, val sources: AskSources)

/** One question of the chat. A null [reply] means the AI is still working on it. */
class AskTurn(val id: Long, val question: String, val reply: AskReply?)

/**
 * Ask AI's one chat, and all there is to how long it lives (the owner's rule, 2026-12-29): in memory only, through a lock, until "New chat" or
 * Inflow closes. While Inflow is locked nothing of it can be read or added to; only the fingerprint opens it again. An answer that arrives
 * while it is locked waits in it.
 */
class AskChat {
  private val turns = mutableListOf<AskTurn>()
  private var nextId = 1L
  private var open = false

  @Synchronized fun unlocked() {
    open = true
  }

  @Synchronized fun locked() {
    open = false
  }

  @Synchronized fun shown(): List<AskTurn> = if (open) turns.toList() else emptyList()

  /** Adds a question: its id and the turns before it. Null while Inflow is locked or another question waits. */
  @Synchronized fun ask(question: String): Pair<Long, List<AskTurn>>? {
    if (!open || turns.any { it.reply == null }) return null
    val before = turns.toList()
    turns += AskTurn(nextId, question, null)
    if (turns.size > MAX_TURNS) turns.removeAt(0)
    return nextId++ to before
  }

  /** Dropped when "New chat" took the question away meanwhile. */
  @Synchronized fun settle(id: Long, reply: AskReply) {
    val i = turns.indexOfFirst { it.id == id }
    if (i >= 0) turns[i] = AskTurn(id, turns[i].question, reply)
  }

  @Synchronized fun clear() = turns.clear()

  /** Android took Inflow's screen away: closed for good, or built anew ([comesBack]) for a new font size or language. Either way the fingerprint comes first again. */
  @Synchronized fun screenGone(comesBack: Boolean) {
    open = false
    if (!comesBack) turns.clear()
  }

  private companion object {
    const val MAX_TURNS = 50
  }
}
