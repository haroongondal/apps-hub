package expo.modules.inflowcore.core

/**
 * What a restart, or a new clock time or time zone, re-arms: the 08:00 and 20:00 summary, the medicine reminders, the
 * bill reminders Run set, the to-do reminders and the keep-alive alarm, each once. All arms are idempotent (each sets
 * its alarms through fixed PendingIntents; the medicine and to-do sweeps notify only what came due after their last
 * run), so the listener reconnecting at boot as well does no harm. One failing never stops the others; the first failure is thrown again after all have run.
 */
object BootRearm {
  const val BOOT_COMPLETED = "android.intent.action.BOOT_COMPLETED"
  /** A restart loses the alarms; a new time or zone moves every local hour they were set for. */
  val ACTIONS = setOf(BOOT_COMPLETED, "android.intent.action.TIME_SET", "android.intent.action.TIMEZONE_CHANGED")

  fun onBoot(action: String?, summary: () -> Unit, medicines: () -> Unit, bills: () -> Unit, todos: () -> Unit, keepAlive: () -> Unit): Boolean {
    if (action !in ACTIONS) return false
    var first: Throwable? = null
    for (arm in listOf(summary, medicines, bills, todos, keepAlive)) {
      try {
        arm()
      } catch (e: Throwable) {
        if (first == null) first = e
      }
    }
    first?.let { throw it }
    return true
  }
}
