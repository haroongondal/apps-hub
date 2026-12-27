package expo.modules.aihubcore.android

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Binder
import android.os.Build
import android.os.IBinder
import android.os.ParcelFileDescriptor
import android.os.RemoteException
import expo.modules.aihubcore.IAiHub
import expo.modules.aihubcore.IAiHubCallback
import expo.modules.aihubcore.core.ApiVersion
import expo.modules.aihubcore.core.Decision
import expo.modules.aihubcore.core.Request

// The signature permission guards the bind; every call still checks its caller (defence in depth).
class AiHubService : Service() {
  private lateinit var worker: Worker

  override fun onCreate() {
    super.onCreate()
    worker = Worker(applicationContext, ::enterForeground, ::leaveForeground)
  }

  override fun onDestroy() {
    worker.shutdown()
    super.onDestroy()
  }

  // Android allows six hours of this type a day, then stops the app if the service stays in the foreground.
  override fun onTimeout(startId: Int, fgsType: Int) {
    leaveForeground()
    stopSelf()
  }

  // Android refuses while the asking app is behind, and once the day's six hours are used.
  // shortcut: Android 9 and older go without, add the call with no type if the hub ever runs on one.
  private fun enterForeground(): Boolean = try {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
      false
    } else {
      getSystemService(NotificationManager::class.java)
        .createNotificationChannel(NotificationChannel(CHANNEL, "While AI hub is working", NotificationManager.IMPORTANCE_LOW))
      val note = Notification.Builder(this, CHANNEL)
        .setSmallIcon(android.R.drawable.stat_notify_sync)
        .setContentTitle("AI hub is working")
        .setContentText("Waiting for an AI answer.")
        .build()
      startForeground(NOTIFICATION_ID, note, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
      true
    }
  } catch (e: RuntimeException) {
    false
  }

  private fun leaveForeground() = stopForeground(STOP_FOREGROUND_REMOVE)

  override fun onBind(intent: Intent?): IBinder = binder

  private fun caller(): Caller = Callers.identify(this, Binder.getCallingUid(), worker.switches()).also { c ->
    (c.decision as? Decision.Deny)?.ask?.let(worker::notePending)
  }

  private fun allowed(): Caller {
    val c = caller()
    (c.decision as? Decision.Deny)?.let { throw SecurityException(it.reason) }
    return c
  }

  private val binder = object : IAiHub.Stub() {
    override fun apiVersion(): Int {
      allowed()
      return ApiVersion.CURRENT
    }

    override fun submit(requestJson: String?, attachment: ParcelFileDescriptor?, callback: IAiHubCallback?) {
      if (callback == null) {
        runCatching { attachment?.close() }
        throw IllegalArgumentException("submit needs a callback.")
      }
      val c = caller()
      val deny = c.decision as? Decision.Deny
      if (deny == null) {
        Heartbeat.beat(this@AiHubService)
        return worker.submit(c, requestJson, attachment, callback)
      }
      runCatching { attachment?.close() }
      try {
        callback.onError(Request.idOf(requestJson), "denied", deny.reason)
      } catch (e: RemoteException) {
        return
      }
    }

    override fun cancel(requestId: String?) = worker.cancel(allowed(), requestId)

    override fun status(): String {
      allowed()
      return worker.status()
    }
  }

  private companion object {
    const val CHANNEL = "working"
    const val NOTIFICATION_ID = 1
  }
}
