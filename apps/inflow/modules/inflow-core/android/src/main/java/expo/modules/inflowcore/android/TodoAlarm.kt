package expo.modules.inflowcore.android

import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.text.format.DateFormat
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import expo.modules.inflowcore.R
import expo.modules.inflowcore.core.InflowPlace
import expo.modules.inflowcore.core.LockScreenNotice
import expo.modules.inflowcore.core.OpenTodo
import expo.modules.inflowcore.core.TodoReminders
import java.time.ZoneId
import java.util.Date

/** One inexact alarm for the next dated to-do, as MedicineReminders has for the next dose. Done and deleted to-dos are not open, so they never ring. */
object TodoAlarm {
  const val CHANNEL = "todos"
  private const val LOG_TAG = "TodoAlarm"
  private const val CONTENT_CODE = 4_000_000   // clear of the other notifiers' request codes
  private val FLAGS = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE

  /** After any change to the to-dos, and with the heartbeat. */
  fun rearm(ctx: Context) {
    val app = ctx.applicationContext
    InflowListener.executor.execute { run(app) }
  }

  private fun tag(id: Long) = "todo:$id"

  /** The owner finished or removed this to-do: its reminder goes if it still shows. */
  fun closed(ctx: Context, id: Long) {
    NotificationManagerCompat.from(ctx).cancel(tag(id), 0)
    rearm(ctx)
  }

  /** Rings what came due since the last run and sets the next alarm. One transaction, so two runs at once cannot ring the same to-do twice. Never throws. */
  internal fun run(ctx: Context) {
    try {
      val store = StoreHolder.get(ctx).getOrNull() ?: return
      val now = System.currentTimeMillis()
      val zone = ZoneId.systemDefault()
      val plan = store.inTransaction {
        store.meta(TodoReminders.ZONE_META)?.takeIf { it != zone.id }?.let { runCatching { ZoneId.of(it) }.getOrNull() }?.let { old -> store.moveTodos { TodoReminders.moved(it, old, zone) } }
        store.setMeta(TodoReminders.ZONE_META, zone.id)
        val armedFor = store.meta(TodoReminders.NEXT_META)?.toLongOrNull()
        TodoReminders.plan(store.datedTodos(minOf(armedFor ?: now, now), now), armedFor, now, zone).also { p ->
          p.next?.let { store.setMeta(TodoReminders.NEXT_META, it.toString()) } ?: store.deleteMeta(TodoReminders.NEXT_META)
        }
      }
      plan.ring.forEachIndexed { i, todo -> post(ctx, todo, zone, silent = i > 0) }   // several at once make one sound
      schedule(ctx, plan.next)
    } catch (e: Exception) {
      Log.w(LOG_TAG, "reminder run failed: ${e.javaClass.simpleName}")
    }
  }

  private fun post(ctx: Context, todo: OpenTodo, zone: ZoneId, silent: Boolean) {
    if (!ReportNotifier.allowed(ctx)) return
    val manager = NotificationManagerCompat.from(ctx)
    manager.createNotificationChannel(NotificationChannel(CHANNEL, "To-do reminders", NotificationManager.IMPORTANCE_HIGH))
    val time = todo.dueAt.takeIf { !TodoReminders.allDay(it, zone) }?.let { DateFormat.getTimeFormat(ctx).format(Date(it)) }
    val notice = LockScreenNotice.todo(time)
    val public = NotificationCompat.Builder(ctx, CHANNEL).setSmallIcon(R.drawable.inflow_report).setContentTitle(notice.title).build()
    val b = NotificationCompat.Builder(ctx, CHANNEL)
      .setSmallIcon(R.drawable.inflow_report).setContentTitle(notice.title).setContentText(notice.text)
      .setCategory(NotificationCompat.CATEGORY_REMINDER).setVisibility(notice.visibility).setPublicVersion(public).setAutoCancel(true).setSilent(silent)
      // Opens the to-do list, behind the fingerprint.
      .setContentIntent(PendingIntent.getActivity(ctx, CONTENT_CODE, Intent(ctx, WidgetOpenActivity::class.java).setIdentifier(InflowPlace.TODOS.key), FLAGS))
    manager.notify(tag(todo.id), 0, b.build())
  }

  // Inexact on purpose, like the medicine alarm: no exact-alarm permission; in Doze it may come some minutes late.
  private fun schedule(ctx: Context, at: Long?) {
    val pi = PendingIntent.getBroadcast(ctx, 0, Intent(ctx, TodoAlarmReceiver::class.java), FLAGS)
    val alarms = ctx.getSystemService(AlarmManager::class.java)
    if (at == null) alarms.cancel(pi) else alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi)
  }
}

/** Not exported: only Inflow's own PendingIntent reaches it. */
class TodoAlarmReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val app = context.applicationContext
    val pending = goAsync()
    InflowListener.executor.execute {
      try {
        TodoAlarm.run(app)
      } finally {
        pending.finish()
      }
    }
  }
}
