package expo.modules.deputyagent.core

import kotlinx.coroutines.delay

object DeviceRules {
  fun line(b: Bounds, d: Direction): IntArray {
    val cx = (b.left + b.right) / 2
    val cy = (b.top + b.bottom) / 2
    val dx = (b.right - b.left) * 3 / 10
    val dy = (b.bottom - b.top) * 3 / 10
    return when (d) {
      Direction.UP -> intArrayOf(cx, cy + dy, cx, cy - dy)
      Direction.DOWN -> intArrayOf(cx, cy - dy, cx, cy + dy)
      Direction.LEFT -> intArrayOf(cx + dx, cy, cx - dx, cy)
      Direction.RIGHT -> intArrayOf(cx - dx, cy, cx + dx, cy)
    }
  }

  fun scrollLine(b: Bounds, d: Direction) = line(
    b,
    when (d) {
      Direction.UP -> Direction.DOWN
      Direction.DOWN -> Direction.UP
      Direction.LEFT -> Direction.RIGHT
      Direction.RIGHT -> Direction.LEFT
    },
  )

  /** Spike S5: a secure window comes back as a black frame, not an error, so it is detected from ARGB samples. */
  fun isBlank(pixels: IntArray) = pixels.isNotEmpty() && pixels.all { p ->
    (p shr 16 and 0xFF) < 16 && (p shr 8 and 0xFF) < 16 && (p and 0xFF) < 16
  }

  /** A window; a higher `layer` lies on top. `app`: an app's own window; `full`: a system window that covers the screen, such as the open shade. */
  data class Pane(val active: Boolean = false, val overlay: Boolean = false, val app: Boolean = false, val full: Boolean = false, val layer: Int = 0)

  /**
   * Which window is the app in front. An accessibility overlay can hold the focus (Clipboard's 1 px window after every copy) without being that
   * app: what it lies on is, or a blocked overlay would press Back in, or end, a task in another app.
   */
  fun front(windows: List<Pane>): Int? {
    val active = windows.indices.firstOrNull { windows[it].active } ?: return null
    if (!windows[active].overlay) return active
    return windows.indices.filter { i -> windows[i].let { !it.overlay && (it.app || it.full) } }.maxByOrNull { windows[it].layer }
  }

  /** The overlays that stay out of a picture and take no tap: a blocked app's, and one Android can't name. Deputy hides its own by itself. */
  fun offLimits(overlays: List<Area>, self: String, trust: (String) -> TrustLevel): List<Area> =
    overlays.filter { it.pkg != self && (it.pkg.isEmpty() || trust(it.pkg) == TrustLevel.BLOCKED) }

  /** An accessibility overlay by its window id. Its app isn't known yet: Android asks that app, and one that hangs takes seconds to answer. */
  data class Overlay(val id: Int, val bounds: Bounds, val layer: Int)

  /** The overlay a finger that goes down here lands on. */
  fun hit(x: Int, y: Int, overlays: List<Overlay>): Overlay? =
    overlays.filter { (_, b) -> x in b.left..b.right && y in b.top..b.bottom }.maxByOrNull { it.layer }

  /** `app` is null for one that is blocked or has no name. */
  fun inTheWay(app: String?) = "not run: ${app?.let { "$it's" } ?: "another app's"} floating window (a bubble, a card or a list) lies there. Scroll a list by its index, act somewhere else, or ask the owner with ask_user to close it."

  /**
   * Sends a finger along `line` (x1, y1, x2, y2) unless it would go down on another app's overlay, trusted or not: the whole gesture goes to the
   * window it starts on, and would act there, such as deleting a clip. `own` is Deputy's chip, hidden by now. Only an overlay that is hit is named.
   */
  suspend fun touch(line: IntArray, own: Int?, overlays: () -> List<Overlay>, name: (Overlay) -> String?, send: suspend () -> String): String {
    val met = hit(line[0], line[1], overlays().filter { it.id != own }) ?: return send()
    return inTheWay(name(met))
  }

  /** The picture with every off-limits overlay painted out where it was before and after the capture, since a list can open or move meanwhile. */
  suspend fun <T : Any> picture(offLimits: () -> List<Area>, shoot: suspend () -> T?, paint: (T, Bounds) -> Unit): T? {
    val before = offLimits()
    return shoot()?.also { shot -> (before + offLimits()).forEach { paint(shot, it.bounds) } }
  }

  /** Matches on where a node is, since the observation's copy may be redacted or carry lifted child labels. */
  fun find(raw: List<NodeRef>, target: NodeRef): Int? = raw.indexOfFirst {
    it.pkg == target.pkg && it.depth == target.depth && it.bounds == target.bounds && it.viewId == target.viewId
  }.takeIf { it >= 0 }

  fun changed(seen: NodeRef, now: NodeRef) =
    seen.viewId != now.viewId || seen.text != now.text || seen.desc != now.desc || seen.bounds != now.bounds

  /** The 0.2.0 phone test: the next alarm was a prayer app's, not the clock's, so its app is named; a blocked one isn't. */
  fun nextAlarm(time: String?, app: String?, blocked: Boolean) = when {
    time == null -> "none"
    blocked -> "$time, set by another app"
    app == null -> time
    else -> "$time, set by $app"
  }

  /** Rule 5 after an approval: the approved element found again by what it is, once the closing keyboard moved it. */
  fun relocate(nodes: List<NodeRef>, target: NodeRef): NodeRef? {
    if (target.viewId == null && target.label == null) return null
    return nodes.singleOrNull { it.copy(bounds = target.bounds, depth = target.depth) == target }
  }

  /** `open_app`'s match. Models use the brand ("Alfalah") where the launcher shows a short label ("Alfa"), so the package counts (0.2.1). */
  fun appMatches(name: String, pkg: String, label: String): Boolean {
    val word = name.filter(Char::isLetterOrDigit)
    return pkg == name || label.contains(name, ignoreCase = true) || (word.length >= 4 && pkg.contains(word, ignoreCase = true))
  }

  /** Whether touching or scrolling an element sets a value. A progress bar has a range too but only shows it, unless it says it can be set. */
  fun adjusts(className: String?, hasRange: Boolean, settable: Boolean) = className in SETTERS || hasRange && (settable || className != "android.widget.ProgressBar")

  private val SETTERS = setOf("android.widget.SeekBar", "android.widget.RatingBar", "android.widget.NumberPicker")

  suspend fun settle(lastEvent: () -> Long, now: () -> Long) {
    val start = now()
    while (now() - start < 3_000 && now() - maxOf(start, lastEvent()) < 400) delay(50)
  }
}
