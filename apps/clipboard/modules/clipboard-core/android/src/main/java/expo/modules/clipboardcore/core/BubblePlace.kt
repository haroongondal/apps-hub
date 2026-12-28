package expo.modules.clipboardcore.core

import kotlin.math.abs
import kotlin.math.roundToInt

/**
 * Where the dragged bubble sits, as distances from the screen's right edge and
 * the keyboard's top, so the spot keeps its meaning when the keyboard resizes
 * (owner 2026-11-13: the fixed spot covered app content while typing).
 */
object BubblePlace {
  /** The finger moving left or up grows the distances, so the bubble follows it. */
  fun dragged(baseDx: Int, baseDy: Int, dxFinger: Float, dyFinger: Float) =
    (baseDx - dxFinger).roundToInt() to (baseDy - dyFinger).roundToInt()

  /** Clamps the distances so the whole bubble stays on screen (under [top] insets) and never sinks under the keyboard. */
  fun clamped(dx: Int, dy: Int, screenW: Int, above: Int, screenH: Int, size: Int, top: Int = 0) =
    dx.coerceIn(0, (screenW - size).coerceAtLeast(0)) to
      dy.coerceIn(0, (screenH - above - size - top).coerceAtLeast(0))

  /**
   * Whether the bubble shows: only while a keyboard is open, and never while the phone is locked. The lock screen's password keyboard is a
   * keyboard too, and an accessibility overlay draws over the lock screen, so without this anyone holding the locked phone could open the
   * clip list (and delete clips) from it.
   */
  fun shows(keyboardTop: Int?, locked: Boolean): Boolean = keyboardTop != null && !locked

  /**
   * The open clip list is sized for the screen it opened on (its width and its height above the keyboard), so after a rotation or a
   * resize it would hang off the screen; it closes instead, and the next tap opens it at the new size.
   */
  fun panelStale(openedW: Int, openedH: Int, screenW: Int, screenH: Int): Boolean = openedW != screenW || openedH != screenH

  /**
   * The rows the bubble's list shows: the first [limit] text rows in list order (saved texts, pinned clips, then newest). Filtering after a cut of
   * [limit] rows of every kind left the list short, or empty with "Nothing to paste yet", when images, passwords or codes came first.
   */
  fun <T> panelRows(rows: Sequence<T>, kindOf: (T) -> String, limit: Int): List<T> =
    rows.filter { kindOf(it) == ClipKind.TEXT.id }.take(limit.coerceAtLeast(0)).toList()

  /** The heading above row [index] of the list when its first [saved] rows are saved texts; with none the list has no headings. */
  fun heading(index: Int, saved: Int): String? = when {
    saved == 0 -> null
    index == 0 -> "Saved texts"
    index == saved -> "Recent clips"
    else -> null
  }

  /** Any direction past the slop starts a drag; the row swipe is sideways only, the bubble goes anywhere. */
  fun isDrag(dxFinger: Float, dyFinger: Float, slop: Int) = abs(dxFinger) > slop || abs(dyFinger) > slop
}
