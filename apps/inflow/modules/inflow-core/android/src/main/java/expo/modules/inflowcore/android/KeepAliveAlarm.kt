package expo.modules.inflowcore.android

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.util.Log
import androidx.core.app.NotificationManagerCompat
import expo.modules.inflowcore.core.AiMeta
import expo.modules.inflowcore.core.KeepAlive
import java.util.concurrent.Executors
import java.util.concurrent.Future
import java.util.concurrent.TimeUnit

/**
 * About every 3 hours, inexact: asks for the listener again when access is granted but it is not connected, and runs a
 * missed Gmail sync or AI batch through their usual one-shot entry points (each guards itself, so a run in progress is
 * never doubled). Posts no notification and sends nothing the app does not already send. Armed at boot, by the heartbeat
 * (app start, app to front, listener connect) and again after every fire.
 */
object KeepAliveAlarm {
  private const val LOG_TAG = "KeepAlive"
  private val FLAGS = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
  internal val executor = Executors.newSingleThreadExecutor { r -> Thread(r, "inflow-keepalive").apply { isDaemon = true } }
  // Its own thread: a fire may wait up to WAIT_MS, which must not hold up the re-arms and the reminder receiver on [executor].
  internal val fireExecutor = Executors.newSingleThreadExecutor { r -> Thread(r, "inflow-keepalive-fire").apply { isDaemon = true } }

  fun rearm(ctx: Context) {
    val app = ctx.applicationContext
    executor.execute { arm(app) }
  }

  /** The next fire 3 hours from now. setAndAllowWhileIdle needs no exact-alarm permission; in Doze it may come late. Never throws. */
  internal fun arm(ctx: Context) {
    try {
      val pi = PendingIntent.getBroadcast(ctx, 0, Intent(ctx, KeepAliveReceiver::class.java), FLAGS)
      ctx.getSystemService(AlarmManager::class.java).setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, KeepAlive.nextAt(System.currentTimeMillis()), pi)
    } catch (e: Exception) {
      Log.w(LOG_TAG, "arming failed: ${e.javaClass.simpleName}")
    }
  }

  /** Runs off the main thread. Always arms the next one, even when a check failed. */
  internal fun fire(ctx: Context) {
    try {
      val store = StoreHolder.get(ctx).getOrNull()
      val actions = KeepAlive.decide(
        System.currentTimeMillis(),
        store?.meta(GmailSync.LAST_SYNC_AT)?.toLongOrNull(),
        store?.meta(AiMeta.LAST_RUN_AT)?.toLongOrNull(),
        NotificationManagerCompat.getEnabledListenerPackages(ctx).contains(ctx.packageName),
        InflowListener.connected.get(),
        aiOn = store?.let { AiConfig(it).on() } == true,
        gmailOn = store?.let { GmailSync.scheduledReady(it) } == true,
      )
      if (KeepAlive.Action.REBIND in actions) InflowListener.rebind(ctx)
      val waits = mutableListOf<Future<*>>()
      if (KeepAlive.Action.GMAIL in actions) waits += GmailSync.runSoon(ctx)
      if (KeepAlive.Action.AI in actions) waits += AiRunner.runIfDueSoon(ctx)
      // Holds the receiver (and so the process) while the runs work, at most WAIT_MS in all; they go on after it if the process lives.
      val deadline = System.currentTimeMillis() + KeepAlive.WAIT_MS
      for (w in waits) {
        try {
          w.get(maxOf(deadline - System.currentTimeMillis(), 0L), TimeUnit.MILLISECONDS)
        } catch (e: Exception) {
          Log.w(LOG_TAG, "a run did not finish in time: ${e.javaClass.simpleName}")
        }
      }
    } catch (e: Exception) {
      Log.w(LOG_TAG, "keep-alive failed: ${e.javaClass.simpleName}")
    } finally {
      arm(ctx)
    }
  }
}

/** Not exported: only Inflow's own PendingIntent reaches it. */
class KeepAliveReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val app = context.applicationContext
    val pending = goAsync()
    KeepAliveAlarm.fireExecutor.execute {
      try {
        KeepAliveAlarm.fire(app)
      } finally {
        pending.finish()
      }
    }
  }
}
