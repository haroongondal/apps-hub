package expo.modules.inflowcore.core

/**
 * What a restart re-arms: the 08:00 and 20:00 summary, the medicine reminders, the bill reminders Run set and the
 * keep-alive alarm, each once. All four arms are idempotent (each sets its alarms through fixed PendingIntents; the
 * medicine sweep notifies only doses due after its last tick), so the listener reconnecting at boot as well does no
 * harm. One failing never stops the others; the first failure is thrown again after all have run.
 */
object BootRearm {
  const val BOOT_COMPLETED = "android.intent.action.BOOT_COMPLETED"

  fun onBoot(action: String?, summary: () -> Unit, medicines: () -> Unit, bills: () -> Unit, keepAlive: () -> Unit): Boolean {
    if (action != BOOT_COMPLETED) return false
    var first: Throwable? = null
    for (arm in listOf(summary, medicines, bills, keepAlive)) {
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
