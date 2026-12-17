package expo.modules.inflowcore.android

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/** Fires at the time a bill reminder was set for and posts its silent card; then the reminder is forgotten, so a restart does not arm it again. */
class SuggestionReminderReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val title = intent.getStringExtra(SuggestionNotifier.EXTRA_TITLE) ?: return
    val app = context.applicationContext
    val id = intent.getLongExtra(SuggestionNotifier.EXTRA_ID, 0L)
    SuggestionNotifier.remindNow(app, id, title, intent.getStringExtra(SuggestionNotifier.EXTRA_PKG))
    val pending = goAsync()
    KeepAliveAlarm.executor.execute {
      try {
        BillReminderAlarm.forget(app, id)
      } finally {
        pending.finish()
      }
    }
  }
}
