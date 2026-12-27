package expo.modules.deputyagent.core

/** P1: the answer, shown over the app a task ended in, since the owner is left there and the finished notification makes no sound. */
object AnswerCard {
  /** How long the card stays; the answer stays in the notification and in History. */
  const val SHOWN_MS = 60_000L

  /** The card's title and text, or null when the owner ended the run themselves or there is nothing to say. */
  fun of(r: RunResult): Pair<String, String>? {
    val title = when (r.status) {
      RunStatus.DONE -> "Deputy finished"
      RunStatus.FAILED -> "Deputy couldn't finish"
      RunStatus.CAPPED -> "Deputy hit a limit"
      RunStatus.STOPPED, RunStatus.DECLINED, RunStatus.INTERRUPTED -> return null
    }
    return r.summary?.trim()?.ifEmpty { null }?.let { title to it }
  }
}
