package expo.modules.deputyagent.core

const val SYSTEM_UI = "com.android.systemui"

data class Bounds(val left: Int, val top: Int, val right: Int, val bottom: Int)

data class NodeRef(
  val pkg: String,
  val text: String?,
  val desc: String?,
  val hint: String?,
  val viewId: String?,
  val bounds: Bounds,
  val clickable: Boolean = false,
  val editable: Boolean = false,
  val scrollable: Boolean = false,
  val password: Boolean = false,
  val visible: Boolean = true,
  val depth: Int = 0,
  val childText: String? = null,
  /** A switch or checkbox: whether it is on; null for anything that can't be checked. */
  val checked: Boolean? = null,
  /** A spinner that turns until something has loaded. */
  val busy: Boolean = false,
  /** A slider, seek bar, rating or number wheel: touching or scrolling it sets a value. */
  val adjusts: Boolean = false,
) {
  val label: String? get() = text?.takeIf { it.isNotBlank() } ?: desc?.takeIf { it.isNotBlank() } ?: childText
}

/** What the screen shows around a step's target, which the target alone doesn't say. */
data class Around(
  /** The target holds a switch, a slider or a number wheel. */
  val holdsSetter: Boolean = false,
  /** The target, or what a finger would start on, is such a control or lies in one: a number wheel's own numbers are plain text. */
  val inSetter: Boolean = false,
  /** The target holds nothing but its own name, and no field on the page holds a value. False unless somebody looked. */
  val plain: Boolean = false,
  /** The target holds nothing but its own name. False unless somebody looked. */
  val alone: Boolean = false,
  /** The target lies in something that can be tapped too and holds more than the target does, such as a share's row. */
  val inMore: Boolean = false,
  /** The element a finger drawn over the screen would start on, in a read-only app. */
  val finger: NodeRef? = null,
)

/** `showsSelf`: Deputy's name is on screen, as on its own App info page. `apps`: every app with a window or an element on it. */
data class ScreenContext(val pkg: String, val title: String?, val showsSelf: Boolean, val unread: List<Bounds> = emptyList(), val apps: Set<String> = setOf(pkg))

enum class Direction { UP, DOWN, LEFT, RIGHT;

  val sideways get() = this == LEFT || this == RIGHT
}

enum class Button { BACK, HOME, RECENTS, NOTIFICATIONS }

/** A parsed model tool call (SPEC §6); indices refer to the latest observation only. */
sealed interface Action {
  data class OpenApp(val pkg: String) : Action
  data class OpenLink(val url: String, val handler: String? = null) : Action
  /** `finger`: the element took no click by itself, so a finger goes down in its middle; only the loop sets it, once it judged what lies there. */
  data class Tap(val index: Int, val finger: Boolean = false) : Action
  data class TapAt(val x: Int, val y: Int) : Action
  data class LongPress(val index: Int) : Action
  data class TypeText(val index: Int, val text: String, val pressEnter: Boolean) : Action
  /** `exact`: only the list's own scroll, never a finger drawn over it, which sideways could act on a row (swipe to cancel), and in the broker app any way. */
  data class Scroll(val direction: Direction, val index: Int?, val exact: Boolean = false) : Action
  data class Swipe(val direction: Direction) : Action
  data class Press(val button: Button) : Action
  data class Wait(val seconds: Int) : Action
  data object Look : Action
  data class OpenSettings(val page: String) : Action
  /** `handler` is the clock app the phone would ask, filled in before the policy judges the step. */
  data class SetAlarm(val hour: Int, val minute: Int, val label: String?, val handler: String? = null) : Action
  data class SetTimer(val seconds: Int, val label: String?, val handler: String? = null) : Action
  /** Photo file names on the phone, made into one video; `handler` is the gallery app, judged like a lookup of its data. */
  data class MakeVideo(val photos: List<String>, val secondsEach: Int, val handler: String? = null) : Action
}
