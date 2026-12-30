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
   * While the broker app is on the screen at all there is no finger for any app: its window can lie on top of what was meant, with a share's row under
   * the finger. `onScreen` has the apps of the last read and `apps` the packages of the app windows as they are now; one that stays without a name ("")
   * could be it. What an element does by itself is left.
   */
  suspend fun touch(line: IntArray, onScreen: Set<String>, apps: () -> List<String>, own: Int?, overlays: () -> List<Overlay>, name: (Overlay) -> String?, send: suspend () -> String): String {
    // Looked at again, since that app can have come up after the last read.
    val now = apps().let { if ("" in it) { delay(200); apps() } else it }
    if (DefaultTrust.BROKER in onScreen || DefaultTrust.BROKER in now) return NO_FINGER
    if ("" in now) return UNNAMED
    // Last, right before the finger: an overlay can open while the windows are looked at.
    val met = hit(line[0], line[1], overlays().filter { it.id != own }) ?: return send()
    return inTheWay(name(met))
  }

  const val NO_FINGER = "not run: the element didn't take it by itself, and Deputy draws no finger while a stock broker's app is on the screen. " +
    "Tap or scroll an element by its index, or close that app's window."
  /** DeviceAdapter's answer to a tap that needs a finger; the loop judges what that could hit first (AgentLoop.press). */
  const val NO_CLICK = "not run: the element didn't take the tap by itself."
  const val UNNAMED = "not run: Android doesn't say which app one of the windows on the screen belongs to, so Deputy draws no finger. Look again."

  /** The picture with every off-limits overlay painted out where it was before and after the capture, since a list can open or move meanwhile. */
  suspend fun <T : Any> picture(offLimits: () -> List<Area>, shoot: suspend () -> T?, paint: (T, Bounds) -> Unit): T? {
    val before = offLimits()
    return shoot()?.also { shot -> (before + offLimits()).forEach { paint(shot, it.bounds) } }
  }

  private fun samePlace(a: NodeRef, b: NodeRef) = a.pkg == b.pkg && a.depth == b.depth && a.bounds == b.bounds && a.viewId == b.viewId

  /**
   * The element of a read that an observation's copy stands for. Its own words count as well as its place, since two can lie in one place ("Pay" over
   * "Statement"); a password's are never kept.
   */
  fun find(raw: List<NodeRef>, target: NodeRef): Int? {
    val fits = raw.indices.filter { i -> raw[i].let { samePlace(it, target) && (target.password || it.text == target.text && it.desc == target.desc) } }
    if (fits.size < 2) return fits.firstOrNull()
    // Rows without words of their own are told apart by those inside them.
    // shortcut: of two alike in that too, the first; tell them apart when an app shows such a pair with different actions.
    val rows = liftChildLabels(raw) { true }.first
    return fits.firstOrNull { rows[it].childText == target.childText }
  }

  /**
   * The element a step acts on, looked at once more right before it: its index in the latest read, or null when it isn't surely the one that was judged.
   * `now` is one element as it is at this moment, null when it is gone. A press in the broker app leans on no earlier read: `again` reads that app anew, and
   * the element must be the only one in its place and pass the rule that let it through once more, or it could be a share's Sell.
   */
  fun live(action: Action, target: NodeRef, refs: List<NodeRef>, onScreen: Set<String>, again: () -> List<NodeRef>, now: (Int) -> NodeRef?): Int? {
    val broker = action !is Action.Scroll && DefaultTrust.brokers(target.pkg, onScreen)
    val nodes = if (broker) again() else refs
    val i = find(nodes, target) ?: return null
    if (broker && (nodes.count { samePlace(it, target) } > 1 || !Policy.isBrokerPage(nodes[i], nodes.around(nodes[i])))) return null
    return i.takeIf { now(i)?.let { changed(nodes[i], it) } == false }
  }

  fun changed(seen: NodeRef, now: NodeRef) =
    seen.pkg != now.pkg || seen.viewId != now.viewId || seen.text != now.text || seen.desc != now.desc || seen.bounds != now.bounds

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
    return pkg == name || label.contains(name, ignoreCase = true) || (word.length >= 4 && pkg.contains(word, ignoreCase = true)) ||
      pkg == DefaultTrust.BROKER && STOCKS.containsMatchIn(name)
  }

  // "Read my broker account" (Jarvis's draft) and "my stocks" name an app whose own name says neither.
  private val STOCKS = Regex("(?i)\\b(?:broker|stocks?\\b)")

  /** Whether touching or scrolling an element sets a value. A progress bar has a range too but only shows it, unless it says it can be set. */
  fun adjusts(className: String?, hasRange: Boolean, settable: Boolean) = className in SETTERS || hasRange && (settable || className != "android.widget.ProgressBar")

  private val SETTERS = setOf("android.widget.SeekBar", "android.widget.RatingBar", "android.widget.NumberPicker")

  suspend fun settle(lastEvent: () -> Long, now: () -> Long) {
    val start = now()
    while (now() - start < 3_000 && now() - maxOf(start, lastEvent()) < 400) delay(50)
  }
}
