package expo.modules.inflowcore.core

/**
 * The keep-alive alarm: about every 3 hours, inexact, so Inflow catches up after HyperOS killed its process.
 * Gmail, the AI batch and the reports run on in-process timers that start only when the listener connects; a kill
 * stops them until the listener is bound again. Each fire asks for a rebind when access is granted but the listener
 * is not connected, and, only while notification access is granted, runs a Gmail sync and an AI batch when their last
 * finished run is older than their own period. It posts nothing and sends nothing new: the runs are the same one-shot entry points the app already uses.
 */
object KeepAlive {
  const val INTERVAL_MS = 3 * 60 * 60_000L
  /** GmailSync's period (15 minutes). */
  const val GMAIL_DUE_MS = 15 * 60_000L
  /** AiRunner's period (30 minutes); its own due check is a minute shorter, so a run this asks for is never refused as early. */
  const val AI_DUE_MS = 30 * 60_000L
  /** How long a fire holds the process (goAsync) while the runs it asked for are working; they go on afterwards if the process lives. */
  const val WAIT_MS = 25_000L

  enum class Action { REBIND, GMAIL, AI }

  fun nextAt(now: Long): Long = now + INTERVAL_MS

  /**
   * [lastGmail] and [lastAi] are the last finished runs (meta), null when there never was one. A time in the future
   * (the clock moved back) counts as due: the runs guard themselves against running twice at once.
   */
  fun decide(now: Long, lastGmail: Long?, lastAi: Long?, listenerAllowed: Boolean, connected: Boolean, aiOn: Boolean, gmailOn: Boolean): Set<Action> {
    val out = LinkedHashSet<Action>()
    if (listenerAllowed && !connected) out += Action.REBIND
    // Without notification access these ran only while Inflow was open; the keep-alive keeps it that way.
    if (!listenerAllowed) return out
    if (gmailOn && due(now, lastGmail, GMAIL_DUE_MS)) out += Action.GMAIL
    if (aiOn && due(now, lastAi, AI_DUE_MS)) out += Action.AI
    return out
  }

  private fun due(now: Long, last: Long?, period: Long): Boolean = last == null || last > now || now - last >= period
}
