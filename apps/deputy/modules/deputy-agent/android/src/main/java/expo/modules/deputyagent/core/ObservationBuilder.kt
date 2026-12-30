package expo.modules.deputyagent.core

import kotlin.math.hypot

/** What the device read: every window's nodes in reading order (SPEC §5). */
data class Screen(
  val pkg: String,
  val app: String,
  val title: String?,
  val keyboardUp: Boolean,
  val viewport: Bounds,
  val nodes: List<NodeRef>,
  val unread: List<Area> = emptyList(),
  /** Every app window on screen with the part it covers, the one in front included; an app that couldn't be named has an empty `pkg`. */
  val windows: List<Area> = emptyList(),
  /** Blocked apps' accessibility overlays lying over the app in front (Clipboard's bubble and list): painted out of a picture, never tapped. */
  val overlays: List<Area> = emptyList(),
) {
  val apps: Set<String> get() = (windows.map { it.pkg } + nodes.map { it.pkg } + pkg).toSet()
}

/** A window on screen and the app it belongs to. In `unread`, one whose nodes aren't read: the keyboard, System UI. */
data class Area(val pkg: String, val bounds: Bounds)

/** `nodes` maps the indices in `text` to their elements, valid for this observation only. */
data class Observation(
  val text: String,
  val nodes: Map<Int, NodeRef>,
  val context: ScreenContext,
  val labelled: Int,
  val app: String,
  val viewport: Bounds,
  /** Every node read, by raw index, including dropped and own-window ones: for hit-tests and click targets, never sent. */
  val all: List<NodeRef>,
  private val clickIndex: List<Int>,
  val screenshotSafe: Boolean,
) {
  /** The node a tap on `all[i]` actually lands on: itself if clickable, else its nearest clickable ancestor. */
  fun clickTarget(i: Int): NodeRef = all[clickIndex[i]]

  fun around(target: NodeRef?, finger: NodeRef? = null) = all.around(target, finger)

  /** What the model gets when the app in front is hidden (StartScreen): no app name, title or element. The policy keeps the real context. */
  fun unseen(code: String) = copy(text = "<screen title=\"not shown\" nodes=\"0\" code=\"$code\">\n" + TagFence.close("screen", code), nodes = emptyMap(), labelled = 0)

  /**
   * Everything a finger that goes down here could press, in any window: which of two that lie over each other is on top, a read doesn't say, and the larger one
   * can be. Only what an element lies in is surely under it.
   */
  fun under(x: Int, y: Int): List<NodeRef> {
    val there = holding(x, y).filter { all[it].clickable || all[it].adjusts }
    return there.filter { i -> there.none { it in i + 1..i + all.inside(i).size } }.map(all::get)
  }

  private fun holding(x: Int, y: Int) = all.indices.filter { i -> all[i].visible && all[i].bounds.let { x in it.left..it.right && y in it.top..it.bottom } }

  fun hit(x: Int, y: Int): Int? = holding(x, y)
    .minByOrNull { i -> all[i].bounds.let { (it.right - it.left).toLong() * (it.bottom - it.top) } }
}

/** The element and everything it lies in, up to the window. */
private fun List<NodeRef>.upwards(n: NodeRef): List<NodeRef> {
  val out = mutableListOf(n)
  for (i in indexOf(n) - 1 downTo 0) if (this[i].depth < out.last().depth) out += this[i]
  return out
}

private fun List<NodeRef>.inside(i: Int) = drop(i + 1).takeWhile { it.depth > this[i].depth }

private fun words(n: NodeRef) = listOf(n.text, n.desc, n.hint, n.childText).mapNotNull { it?.trim()?.ifEmpty { null } }

private fun sets(n: NodeRef) = n.checked != null || n.adjusts

/** What a read shows around a step's target: what it lies in, and everything inside it, drawn or not. */
internal fun List<NodeRef>.around(target: NodeRef?, finger: NodeRef? = null): Around {
  val inSetter = listOfNotNull(target, finger).flatMap { upwards(it) }.any(::sets)
  val at = target?.let(::indexOf) ?: -1
  if (target == null || at < 0) return Around(inSetter = inSetter, finger = finger)
  val inside = inside(at)
  val names = (inside + target).flatMap(::words).toSet()
  // A field with text, or a PIN whose text is never read, is a value that a tap beside it could send.
  val filled = any { it.editable && (it.password || !it.text.isNullOrBlank()) }
  val alone = names.size == 1 && inside.none { it.clickable || it.editable || it.scrollable || it.pkg != target.pkg }
  val above = upwards(target)
  val outer = above.drop(1).lastOrNull { it.clickable }
  return Around(
    holdsSetter = inside.any(::sets),
    inSetter = inSetter,
    plain = alone && !filled,
    alone = alone,
    inMore = outer != null && (inside(indexOfFirst { it === outer }) + outer).any { n -> words(n).any { it !in names } || n.clickable && n !in above },
    finger = finger,
  )
}

private const val ROW_MAX = 120

/** Spike S4: a clickable row often has no text and its label sits in children; returns the rows and the children used. */
internal fun liftChildLabels(nodes: List<NodeRef>, readable: (String) -> Boolean): Pair<List<NodeRef>, Set<Int>> {
  val out = nodes.toMutableList()
  val used = HashSet<Int>()
  for ((i, row) in nodes.withIndex()) {
    if (!row.clickable || row.password || row.label != null) continue
    val parts = ArrayList<String>()
    var nested = Int.MAX_VALUE
    var j = i + 1
    while (j < nodes.size && nodes[j].depth > row.depth) {
      val c = nodes[j]
      if (c.depth <= nested) nested = Int.MAX_VALUE
      when {
        c.depth > nested -> Unit
        c.clickable || c.editable || c.scrollable -> nested = c.depth
        // Rule 2: an embedded view (a widget, another app's window inside this one) keeps its own app; a blocked one is never read.
        c.visible && !c.password && readable(c.pkg) -> c.label?.let {
          parts += it
          // A part the cut would drop, such as the price after a long title, keeps its own line.
          if (parts.sumOf { p -> p.length + 2 } - 2 <= ROW_MAX) used += j
        }
      }
      j++
    }
    if (parts.isNotEmpty()) out[i] = row.copy(childText = parts.joinToString(", ").take(ROW_MAX))
  }
  return out to used
}

class ObservationBuilder(
  private val policy: Policy,
  private val selfLabel: String,
  private val maxNodes: Int = 150,
  private val maxChars: Int = 8_000,
) {
  /**
   * `code` is the run's TagFence code for the <screen> wrapper; without one (tools, tests) the tags are plain. An app that `hides` names
   * (StartScreen) is left out as a blocked one is, and asked about again on every read, since the read itself can end the hiding.
   */
  fun build(pkg: String, code: String? = null, hides: (String) -> Boolean = { false }, read: () -> Screen): Observation? {
    if (!policy.preObserve(pkg)) return null
    val screen = read()
    if (!policy.preObserve(screen.pkg)) return null
    // Rule 2: the shade's rows all belong to System UI, whatever app posted them, so a blocked app's can't be left out.
    val shade = screen.pkg == SYSTEM_UI
    val readable = { p: String -> readable(p, screen.pkg) && !hides(p) }
    val (nodes, lifted) = if (shade) emptyList<NodeRef>() to emptySet() else liftChildLabels(screen.nodes, readable)
    val lines = nodes.mapIndexedNotNull { i, n ->
      if (i !in lifted && readable(n.pkg)) TreeDump.line(i, shorten(n))?.let { Triple(i, n, it) } else null
    }
    val cx = (screen.viewport.left + screen.viewport.right) / 2.0
    val cy = (screen.viewport.top + screen.viewport.bottom) / 2.0
    var chars = 0
    val kept = lines
      .sortedBy { (_, n) -> hypot((n.bounds.left + n.bounds.right) / 2.0 - cx, (n.bounds.top + n.bounds.bottom) / 2.0 - cy) }
      .filterIndexed { rank, (_, _, line) -> rank < maxNodes && (chars + line.length + 1 <= maxChars).also { if (it) chars += line.length + 1 } }
      .sortedBy { it.first }
    val keyboard = if (screen.keyboardUp) "up" else "down"
    val header = "<screen app=\"${TreeDump.esc(screen.app)}\" pkg=\"${TreeDump.esc(screen.pkg)}\" title=\"${TreeDump.esc(if (shade) SHADE else screen.title.orEmpty())}\" " +
      "keyboard=\"$keyboard\" nodes=\"${kept.size}\" dropped=\"${lines.size - kept.size}\"" + (code?.let { " code=\"$it\"" } ?: "") + ">"
    return Observation(
      text = header + "\n" + kept.joinToString("") { it.third + "\n" } + (code?.let { TagFence.close("screen", it) } ?: "</screen>"),
      nodes = kept.associate { (i, n) -> i to redact(n) },
      context = ScreenContext(screen.pkg, screen.title, screen.nodes.any { it.label?.contains(selfLabel, ignoreCase = true) == true }, (screen.unread + screen.overlays).map { it.bounds }, screen.apps),
      labelled = kept.count { it.second.label != null },
      app = screen.app,
      viewport = screen.viewport,
      all = masked(nodes, readable),
      clickIndex = clickIndex(nodes),
      screenshotSafe = (screen.nodes.map { it.pkg } + screen.unread.map { it.pkg }).all { readable(it, screen.pkg) } && (screen.nodes.map { it.pkg } + screen.windows.map { it.pkg }).none(hides),
    )
  }

  /**
   * [obs] with [now], the element [target] as it is at this moment and all that lies in it, in the place of what was read of them; and that element in it.
   * For judging a step once more; never sent.
   */
  fun renew(obs: Observation, target: NodeRef, now: List<NodeRef>): Pair<Observation, NodeRef>? {
    val at = obs.all.indexOf(target).takeIf { it >= 0 } ?: return null
    val readable = { p: String -> readable(p, obs.context.pkg) }
    val all = obs.all.take(at) + masked(liftChildLabels(now, readable).first, readable) + obs.all.drop(at + 1 + obs.all.inside(at).size)
    return obs.copy(all = all, clickIndex = clickIndex(all)) to all[at]
  }

  private fun masked(nodes: List<NodeRef>, readable: (String) -> Boolean) =
    nodes.map { if (readable(it.pkg)) redact(it) else it.copy(text = null, desc = null, hint = null, viewId = null, childText = null) }

  /** The owner's money, messages and documents on another app's screen, as on a home-screen widget, are not part of the task: read only in those apps themselves. */
  private fun readable(pkg: String, front: String) = policy.preObserve(pkg) && (pkg == front || pkg !in PRIVATE_WIDGETS)

  private fun clickIndex(nodes: List<NodeRef>): List<Int> {
    val ancestors = ArrayDeque<Int>()
    return nodes.mapIndexed { i, n ->
      while (ancestors.isNotEmpty() && nodes[ancestors.last()].depth >= n.depth) ancestors.removeLast()
      (if (n.clickable) i else ancestors.lastOrNull { nodes[it].clickable } ?: i).also { ancestors.addLast(i) }
    }
  }

  private fun redact(n: NodeRef) = if (n.password) n.copy(text = null, desc = null) else n

  private fun shorten(n: NodeRef) = n.copy(text = n.text?.let(::cut), desc = n.desc?.let(::cut), childText = n.childText?.let(::cut))

  private fun cut(s: String) = if (s.length > MAX_FIELD) s.take(MAX_FIELD - 1) + "…" else s

  private companion object {
    const val MAX_FIELD = 2_000
    val PRIVATE_WIDGETS = setOf("com.haroon.inflow", "com.haroon.pdfeditor")
    const val SHADE = "not read: the notification shade, lock screen or a system dialog. Press back"
  }
}
