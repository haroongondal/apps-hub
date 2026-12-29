package expo.modules.notchisland.core

/**
 * What Halo remembers about the Notch's switch in Accessibility settings. Android tells an app nothing when that switch goes off, so
 * Halo compares. offSince is when it was found off, which can be later than when it went off.
 */
data class NotchSwitch(val wasOn: Boolean = false, val offSince: Long? = null) {
  data class Look(val state: NotchSwitch, val tell: Boolean)

  /** tell is true once each time the switch went from on to off. */
  fun seen(enabled: Boolean, now: Long): Look = when {
    enabled -> Look(NotchSwitch(wasOn = true), false)
    wasOn -> Look(NotchSwitch(offSince = now), true)
    else -> Look(this, false)
  }

  /** The person wants it off: nothing is said until they turn it on again. */
  fun keptOff() = NotchSwitch()

  /** On or off; null when it is off and that is how the person left it. */
  fun reported(enabled: Boolean): Boolean? = if (enabled) true else if (wasOn || offSince != null) false else null
}

/** Two readings of "enabled_accessibility_services" compared, in counts only: the log is on screen and names no other app. */
data class ListChange(val notch: Boolean, val notchMoved: Boolean, val left: Int, val joined: Int)

fun listChange(before: String?, after: String?, pkg: String, cls: String): ListChange {
  fun others(list: String?) = list.orEmpty().split(':').filter { it.isNotBlank() && !serviceEnabled(it, pkg, cls) }.toSet()
  val on = serviceEnabled(after, pkg, cls)
  return ListChange(on, on != serviceEnabled(before, pkg, cls), (others(before) - others(after)).size, (others(after) - others(before)).size)
}
