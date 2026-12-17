package expo.modules.deputyagent.android

import android.content.Context
import android.content.Intent
import android.os.SystemClock
import expo.modules.deputyagent.applink.AppLinkTarget
import expo.modules.deputyagent.core.GatePing
import expo.modules.deputyagent.core.PingTransport
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/**
 * "A gate opened or closed", to Halo only, with no data: Halo re-reads Deputy's `waiting` share, which keeps its own guard. Only while the owner's
 * "waiting" share switch is on; one ping a minute (the trailing ping lives on this process's timer, so process death drops it).
 */
object HaloPing {
  private val timer = Executors.newSingleThreadScheduledExecutor { r -> Thread(r, "deputy-ping").apply { isDaemon = true } }
  @Volatile private var ping: GatePing? = null

  fun changed(context: Context) {
    val app = context.applicationContext
    val p = ping ?: synchronized(this) { ping ?: build(app).also { ping = it } }
    runCatching { p.changed() }
  }

  private fun build(app: Context) = GatePing(
    shareOn = { OwnerStore.linkShares(app)["waiting"] == true },
    transport = object : PingTransport {
      // Explicit (package set), no extras, no fallback: the receiver is asked first, then the broadcast carries the link permission.
      override fun trusted(action: String, pkg: String) = AppLinkTarget.trustedReceiver(app, Intent(action).setPackage(pkg))

      override fun send(action: String, pkg: String) = app.sendBroadcast(Intent(action).setPackage(pkg), AppLinkTarget.LINK_PERMISSION)
    },
    clock = SystemClock::elapsedRealtime,
    later = { delay, task -> runCatching { timer.schedule(task, delay, TimeUnit.MILLISECONDS) } },
  )
}
