package expo.modules.netlenscore

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.ConnectivityManager
import android.net.Network
import android.net.Uri
import android.net.wifi.WifiInfo
import android.net.wifi.WifiManager
import android.os.Build
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.PeriodicWorkRequest
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject

class LinkWatchWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
  override suspend fun doWork(): Result {
    LinkWatch.check(applicationContext)
    return Result.success()
  }
}

/** Every 15 minutes: how well this phone reaches the router and the internet over the Wi-Fi the owner switched it on for. */
object LinkWatch {
  private const val WORK = "homenet-link-watch"
  private const val PREFS = "homenet_link_watch"
  private const val KEY = "state"
  private const val CHANNEL = "homenet-connection"
  private const val NOTIFICATION = 0x4e450001
  private const val CHECKS_URL = "netlens://checks"
  private const val PROBE_GAP_MS = 200L
  private const val CONFIRM_AFTER_MS = 20_000L
  private const val ROUTER_TIMEOUT_MS = 350
  private const val INTERNET_TIMEOUT_MS = 1000
  private val ROUTER_PORTS = listOf(80, 53, 443)
  private val lock = Any()

  fun load(context: Context): LinkRules.State = synchronized(lock) {
    val raw = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY, null)
    runCatching { raw?.let { fromJson(JSONObject(it)) } }.getOrNull() ?: LinkRules.State()
  }

  private fun update(context: Context, change: (LinkRules.State) -> LinkRules.State): LinkRules.State = synchronized(lock) {
    val next = change(load(context))
    context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(KEY, toJson(next).toString()).commit()
    next
  }

  /** On keeps the current router's address; the first check runs at once. Off stops the checks and deletes the history. */
  fun set(context: Context, on: Boolean): LinkRules.State {
    val work = WorkManager.getInstance(context)
    if (!on) {
      work.cancelUniqueWork(WORK)
      return update(context) { LinkRules.State() }
    }
    val gateway = PlatformNetwork.detect(context)?.gatewayIp ?: return load(context)
    val next = update(context) { if (it.gatewayIp == gateway) it else LinkRules.State(gatewayIp = gateway) }
    // No network constraint: Android counts a Wi-Fi without internet as no network, and that is the outage to report.
    work.enqueueUniquePeriodicWork(
      WORK,
      ExistingPeriodicWorkPolicy.UPDATE,
      PeriodicWorkRequest.Builder(LinkWatchWorker::class.java, 15, TimeUnit.MINUTES)
        .setConstraints(Constraints.Builder().setRequiresBatteryNotLow(true).build()).build(),
    )
    return next
  }

  suspend fun check(context: Context) {
    val gateway = load(context).gatewayIp ?: return
    var sample = measure(context, gateway) ?: return
    // A short hiccup is not worth a notification: only a problem still there on a second look counts.
    if (LinkRules.problem(sample) != LinkRules.Problem.NONE) {
      delay(CONFIRM_AFTER_MS)
      sample = measure(context, gateway) ?: return
    }
    var alert: LinkRules.Problem? = null
    update(context) { s ->
      if (s.gatewayIp != gateway) return@update s
      val (next, found) = LinkRules.after(s, sample)
      alert = found
      next
    }
    alert?.let { notify(context, it) }
  }

  /** Null when this phone is not on that Wi-Fi, or a VPN keeps HomeNet's sockets off it: then there is nothing true to say. */
  private suspend fun measure(context: Context, gateway: String): LinkRules.Sample? {
    val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return null
    if (PlatformNetwork.detect(context)?.gatewayIp != gateway) return null
    val lan = PlatformNetwork.lanOnly(cm) ?: return null
    if (runCatching { lan.socketFactory.createSocket().close() }.isFailure) return null
    val (router, one, two) = coroutineScope {
      val r = async { burst(lan, gateway, ROUTER_PORTS, ROUTER_TIMEOUT_MS) }
      val a = async { burst(lan, "1.1.1.1", listOf(53), INTERNET_TIMEOUT_MS) }
      val b = async { burst(lan, "8.8.8.8", listOf(53), INTERNET_TIMEOUT_MS) }
      Triple(r.await(), a.await(), b.await())
    }
    // The Wi-Fi went away while measuring: the lost probes say nothing about it.
    if (PlatformNetwork.lanOnly(cm) != lan) return null
    val wifi = wifiInfo(context, cm, lan)
    return LinkRules.Sample(
      at = System.currentTimeMillis(),
      router = router.takeIf { it.avgMs != null },
      internet = LinkRules.best(one, two),
      signalDbm = wifi?.let { LinkRules.signal(it.rssi) },
      channel = wifi?.let { LinkRules.channel(it.frequency) },
    )
  }

  private suspend fun burst(lan: Network, ip: String, ports: List<Int>, timeoutMs: Int): LinkRules.Hop = withContext(Dispatchers.IO) {
    LinkRules.hop(
      List(LinkRules.PROBES) { i ->
        if (i > 0) delay(PROBE_GAP_MS)
        TcpProbe.connect(ip, ports[i % ports.size], timeoutMs) { lan.socketFactory.createSocket() }
      },
    )
  }

  /** Signal and channel only. The Wi-Fi name would need the location permission, so it is never read. */
  @Suppress("DEPRECATION") // connectionInfo: the only source before Android 12
  private fun wifiInfo(context: Context, cm: ConnectivityManager, lan: Network): WifiInfo? {
    if (Build.VERSION.SDK_INT >= 31) return cm.getNetworkCapabilities(lan)?.transportInfo as? WifiInfo
    return (context.applicationContext.getSystemService(Context.WIFI_SERVICE) as? WifiManager)?.connectionInfo
  }

  private fun notify(context: Context, problem: LinkRules.Problem) {
    if (Build.VERSION.SDK_INT >= 33 &&
      context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
    ) return
    val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
    val (title, text) = when (problem) {
      LinkRules.Problem.WIFI -> "Your Wi-Fi is dropping data" to "This phone is losing contact with your router. Move closer to it, or check its Wi-Fi channel."
      LinkRules.Problem.INTERNET -> "Your internet is dropping data" to "Your router answers, but the connection past it is losing data."
      LinkRules.Problem.DOWN -> "Your internet is down" to "Your router answers, but nothing past it does."
      LinkRules.Problem.NONE -> return
    }
    val builder = if (Build.VERSION.SDK_INT >= 26) {
      nm.createNotificationChannel(NotificationChannel(CHANNEL, "Connection problems", NotificationManager.IMPORTANCE_DEFAULT))
      Notification.Builder(context, CHANNEL)
    } else {
      @Suppress("DEPRECATION") Notification.Builder(context)
    }
    val open = PendingIntent.getActivity(
      context,
      NOTIFICATION,
      Intent(Intent.ACTION_VIEW, Uri.parse(CHECKS_URL)).setPackage(context.packageName),
      PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )
    nm.notify(
      NOTIFICATION,
      builder.setSmallIcon(android.R.drawable.ic_dialog_info).setContentTitle(title).setContentText(text)
        .setStyle(Notification.BigTextStyle().bigText(text)).setAutoCancel(true).setContentIntent(open).build(),
    )
  }

  fun status(state: LinkRules.State): Map<String, Any?> = mapOf(
    "supported" to true,
    "on" to state.on,
    "samples" to state.samples.map {
      mapOf(
        "at" to it.at,
        "routerMs" to it.router?.avgMs,
        "routerLossPct" to it.router?.lossPct,
        "internetMs" to it.internet.avgMs,
        "internetLossPct" to it.internet.lossPct,
        "signalDbm" to it.signalDbm,
        "channel" to it.channel,
        "problem" to LinkRules.problem(it).name,
      )
    },
  )

  private fun toJson(s: LinkRules.State): JSONObject = JSONObject()
    .put("gatewayIp", s.gatewayIp ?: JSONObject.NULL)
    .put("alerted", s.alerted.name)
    .put("lastAlertAt", s.lastAlertAt)
    .put("samples", JSONArray(s.samples.map {
      // A null value drops the key, and a missing key reads back as null.
      JSONObject().put("at", it.at).put("rMs", it.router?.avgMs).put("rLoss", it.router?.lossPct)
        .put("iMs", it.internet.avgMs).put("iLoss", it.internet.lossPct).put("dbm", it.signalDbm).put("ch", it.channel)
    }))

  private fun JSONObject.intOrNull(key: String): Int? = if (isNull(key)) null else getInt(key)

  private fun fromJson(o: JSONObject): LinkRules.State {
    val samples = o.getJSONArray("samples")
    return LinkRules.State(
      gatewayIp = if (o.isNull("gatewayIp")) null else o.getString("gatewayIp"),
      alerted = LinkRules.Problem.valueOf(o.getString("alerted")),
      lastAlertAt = o.getLong("lastAlertAt"),
      samples = (0 until samples.length()).map { samples.getJSONObject(it) }.map { s ->
        LinkRules.Sample(
          s.getLong("at"),
          s.intOrNull("rLoss")?.let { LinkRules.Hop(s.intOrNull("rMs"), it) },
          LinkRules.Hop(s.intOrNull("iMs"), s.getInt("iLoss")),
          s.intOrNull("dbm"),
          s.intOrNull("ch"),
        )
      },
    )
  }
}
