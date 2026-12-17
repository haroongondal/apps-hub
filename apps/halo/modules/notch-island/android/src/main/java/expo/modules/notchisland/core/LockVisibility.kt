package expo.modules.notchisland.core

/**
 * How a notification may show on the lock screen: the stricter of the app's own visibility and the owner's per-channel
 * lock-screen setting (Ranking.lockscreenVisibilityOverride). Values are Notification.VISIBILITY_*, copied so this stays plain JVM.
 */
object LockVisibility {
  const val SECRET = -1
  const val PRIVATE = 0
  const val PUBLIC = 1
  /** NotificationListenerService.Ranking.VISIBILITY_NO_OVERRIDE. */
  const val NO_OVERRIDE = -1000

  /** override is null when the ranking could not be read, which counts as private at most; an unknown value counts as the stricter one. */
  fun effective(app: Int, override: Int?): Int {
    val a = known(app)
    val o = when (override) {
      null -> PRIVATE
      NO_OVERRIDE -> PUBLIC
      else -> known(override)
    }
    return minOf(a, o)
  }

  private fun known(v: Int) = when {
    v < SECRET -> SECRET
    v > PUBLIC -> PRIVATE
    else -> v
  }
}
