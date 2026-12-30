package expo.modules.aihubcore.core

/**
 * A card out of sight behind a window it opened. Android tells it nothing until it is in front again, and after a hand-over that may be never: Nexus and
 * Deputy go on in their own task. So it looks whether it is alone in its task. Twice in a row, because it is alone for a moment on its way back too.
 */
class WaitBehind {
  private var wait = FIRST_MS
  private var wasAlone = false

  /** How long until the next look, or null when the card is over. */
  fun next(alone: Boolean): Long? {
    if (alone && wasAlone) return null
    wasAlone = alone
    wait = if (alone) FIRST_MS else minOf(wait * 2, MOST_MS)
    return wait
  }

  companion object {
    const val FIRST_MS = 1_000L
    private const val MOST_MS = 30_000L
  }
}
