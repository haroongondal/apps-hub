package expo.modules.inflowcore.core

/**
 * What a restart re-arms: the 08:00 and 20:00 summary and the medicine reminders, each once.
 * Both arms are idempotent (the summary sets one alarm through one PendingIntent; the medicine
 * sweep notifies only doses due after its last tick), so the listener reconnecting at boot as
 * well does no harm. One failing never stops the other.
 */
object BootRearm {
  const val BOOT_COMPLETED = "android.intent.action.BOOT_COMPLETED"

  fun onBoot(action: String?, summary: () -> Unit, medicines: () -> Unit): Boolean {
    if (action != BOOT_COMPLETED) return false
    try {
      summary()
    } finally {
      medicines()
    }
    return true
  }
}
