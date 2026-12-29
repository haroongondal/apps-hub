package expo.modules.inflowcore.android

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.util.Log
import expo.modules.inflowcore.core.AUTOPILOT_META
import expo.modules.inflowcore.core.AutopilotSettings
import expo.modules.inflowcore.core.BillReminder
import expo.modules.inflowcore.core.BillReminders

/**
 * The bill reminders Run sets. Each is one inexact alarm per suggestion (request code = its id, so setting it again
 * replaces it) and one entry in meta, so a restart or a force-stop, which both clear alarms, can arm it again.
 * The entry goes when the reminder fires.
 */
object BillReminderAlarm {
  private const val LOG_TAG = "BillReminder"
  private val FLAGS = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE

  /** Run on a bill: remember it, then set the alarm. */
  fun set(ctx: Context, store: SqlItemStore, id: Long, title: String, pkg: String?, at: Long) {
    try {
      store.inTransaction { write(store, BillReminders.add(read(store), BillReminder(id, at))) }
    } catch (e: Exception) {
      Log.w(LOG_TAG, "saving the reminder failed: ${e.javaClass.simpleName}")   // the alarm is still set; only a restart would lose it
    }
    alarm(ctx, id, title, pkg, at)
  }

  /** The reminder fired: it is not armed again, and Jarvis still knows that the bill was reminded, not paid. */
  fun forget(ctx: Context, id: Long) {
    try {
      val store = StoreHolder.get(ctx).getOrNull() ?: return
      store.inTransaction {
        val list = read(store)
        list.firstOrNull { it.id == id }?.let { store.setMeta(BillReminders.RUNG_META, BillReminders.rung(store.meta(BillReminders.RUNG_META), it)) }
        write(store, BillReminders.remove(list, id))
      }
    } catch (e: Exception) {
      Log.w(LOG_TAG, "forgetting the reminder failed: ${e.javaClass.simpleName}")
    }
  }

  /** On the keep-alive's thread: the heartbeat (app start, app to front, listener connect). */
  fun rearm(ctx: Context) {
    val app = ctx.applicationContext
    KeepAliveAlarm.executor.execute { rearmNow(app) }
  }

  /**
   * Arms every remembered reminder again, each at its own time (one that passed while the phone was off, less than a
   * day ago, a minute from now); drops those more than a day late and those whose suggestion is gone. Idempotent:
   * the same request code replaces the alarm. Never throws.
   */
  fun rearmNow(ctx: Context) {
    try {
      val store = StoreHolder.get(ctx).getOrNull() ?: return
      val now = System.currentTimeMillis()
      val suggestions = SqlSuggestionStore(store.db)
      val pkg = AutopilotSettings.fromJson(store.meta(AUTOPILOT_META)).bankApp
      val armed = store.inTransaction {
        val list = BillReminders.toArm(read(store), now).mapNotNull { r -> suggestions.get(r.id)?.let { r to it.title } }
        write(store, BillReminders.kept(read(store), now).filter { k -> list.any { it.first.id == k.id } })
        list
      }
      for ((r, title) in armed) alarm(ctx, r.id, title, pkg, r.at)
    } catch (e: Exception) {
      Log.w(LOG_TAG, "re-arming failed: ${e.javaClass.simpleName}")
    }
  }

  private fun read(store: SqlItemStore) = BillReminders.parse(store.meta(BillReminders.META))

  private fun write(store: SqlItemStore, list: List<BillReminder>) {
    BillReminders.format(list)?.let { store.setMeta(BillReminders.META, it) } ?: store.deleteMeta(BillReminders.META)
  }

  private fun alarm(ctx: Context, id: Long, title: String, pkg: String?, at: Long) {
    val i = Intent(ctx, SuggestionReminderReceiver::class.java)
      .putExtra(SuggestionNotifier.EXTRA_ID, id).putExtra(SuggestionNotifier.EXTRA_TITLE, title).putExtra(SuggestionNotifier.EXTRA_PKG, pkg)
    val pi = PendingIntent.getBroadcast(ctx, id.toInt(), i, FLAGS)
    ctx.getSystemService(AlarmManager::class.java).setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi)
  }
}
