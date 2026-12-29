package expo.modules.aihubcore.core

/**
 * AI hub's screens share one React host. It knows one current screen, crashes when another one pauses, and must hear the current one's pause before the
 * next one's resume. Android promises neither: two screens can be resumed at once, for a moment or side by side in split screen, and the one that stays
 * gets no new resume when the other goes. So this keeps the resumed screens and tells the host only when the one in front changes.
 */
class FrontScreen<S : Any>(private val pause: (S) -> Unit, private val resume: (S) -> Unit) {
  // The one in front last.
  private val open = mutableListOf<S>()

  /** Resumed, or touched while another one is resumed too. */
  fun resumed(screen: S) = change { open -= screen; open += screen }

  /** Paused or destroyed. */
  fun paused(screen: S) = change { open -= screen }

  private fun change(edit: () -> Unit) {
    val before = open.lastOrNull()
    edit()
    val now = open.lastOrNull()
    if (now === before) return
    before?.let(pause)
    now?.let(resume)
  }
}
