package expo.modules.netlenscore

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.drawable.Icon
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.net.Uri
import android.os.Build
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequest
import androidx.work.PeriodicWorkRequest
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import expo.modules.netlenscore.applink.AppLinkGuard
import expo.modules.netlenscore.applink.AppLinkTarget
import java.net.Inet4Address
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit

class WhoIsHomeWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
  override suspend fun doWork(): Result {
    HomeWatchStore.checkRan(applicationContext)
    HomeWatch.checkWhoIsHome(applicationContext)
    return Result.success()
  }
}

class NewDeviceWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
  override suspend fun doWork(): Result {
    HomeWatchStore.checkRan(applicationContext)
    HomeWatch.checkNewDevices(applicationContext)
    return Result.success()
  }
}

/** The home_now check (HomeNow) every 15 minutes; then it re-arms the Wi-Fi wake-up (a reboot drops it), or drops it if a switch went off. */
class HomeNowWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
  override suspend fun doWork(): Result {
    HomeWatchStore.checkRan(applicationContext)
    HomeWatch.checkHomeNow(applicationContext)
    HomeWatch.watchWifi(applicationContext)
    return Result.success()
  }
}

/** One home_now check soon after a Wi-Fi came up. It never re-arms the wake-up, so it cannot wake itself again. */
class HomeNowSoonWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
  override suspend fun doWork(): Result {
    HomeWatch.checkHomeNow(applicationContext, soon = true)
    return Result.success()
  }
}

/** Android sends this (not exported) when a Wi-Fi network comes up, while the home Wi-Fi share is on; it only queues a check. */
class HomeNowNetworkReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    runCatching { HomeWatch.checkHomeNowSoon(context) }
  }
}

/** "This is mine" on a new-device notification: the device counts as known from now on. */
class ThisIsMineReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val ip = intent.getStringExtra(HomeWatch.EXTRA_IP) ?: return
    HomeWatchStore.update(context) { it.copy(alerts = NewDevices.acknowledge(it.alerts, ip, System.currentTimeMillis())) }
    (context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager)?.cancel(HomeWatch.notificationId(ip))
  }
}

object HomeWatch {
  const val EXTRA_IP = "expo.modules.netlenscore.extra.IP"
  private const val WHO_IS_HOME_WORK = "homenet-who-is-home"
  private const val NEW_DEVICE_WORK = "homenet-new-devices"
  private const val HOME_NOW_WORK = "homenet-home-now"
  private const val HOME_NOW_SOON_WORK = "homenet-home-now-soon"
  private const val HOME_NOW_SOON_DELAY_S = 2L
  private const val HOME_NOW_NETWORK_REQUEST = 0x4e45
  // A new id: the old channel was made before it was locked, and Android fixes a channel's lock-screen visibility when it is first made.
  private const val CHANNEL = "homenet-new-devices-locked"
  private const val OLD_CHANNEL = "homenet-new-devices"
  private const val DEVICES_URL = "netlens://devices"
  private const val TIMEOUT_MS = 350
  private const val MAX_NOTIFICATIONS = 5

  data class HomeLan(val network: Network, val localIp: String)

  fun schedule(context: Context, settings: HomeSettings) {
    val work = WorkManager.getInstance(context)
    val constraints = Constraints.Builder()
      .setRequiredNetworkType(NetworkType.CONNECTED)
      .setRequiresBatteryNotLow(true)
      .build()
    if (settings.whoIsHome && settings.home != null) {
      work.enqueueUniquePeriodicWork(
        WHO_IS_HOME_WORK,
        ExistingPeriodicWorkPolicy.UPDATE,
        PeriodicWorkRequest.Builder(WhoIsHomeWorker::class.java, 15, TimeUnit.MINUTES).setConstraints(constraints).build(),
      )
    } else {
      work.cancelUniqueWork(WHO_IS_HOME_WORK)
    }
    if (settings.newDevices && settings.home != null) {
      work.enqueueUniquePeriodicWork(
        NEW_DEVICE_WORK,
        ExistingPeriodicWorkPolicy.UPDATE,
        PeriodicWorkRequest.Builder(NewDeviceWorker::class.java, settings.newDeviceHours.toLong(), TimeUnit.HOURS)
          .setConstraints(constraints).build(),
      )
    } else {
      work.cancelUniqueWork(NEW_DEVICE_WORK)
    }
    if (settings.home != null && HomeNow.served(settings.share, settings.homeNow)) {
      work.enqueueUniquePeriodicWork(
        HOME_NOW_WORK,
        ExistingPeriodicWorkPolicy.UPDATE,
        PeriodicWorkRequest.Builder(HomeNowWorker::class.java, 15, TimeUnit.MINUTES).setConstraints(constraints).build(),
      )
      watchWifi(context, settings)
      checkHomeNowSoon(context)
    } else {
      work.cancelUniqueWork(HOME_NOW_WORK)
      work.cancelUniqueWork(HOME_NOW_SOON_WORK)
      watchWifi(context, settings)
      HomeWatchStore.clearHomeNow(context)
    }
  }

  /** One home_now check soon (a Wi-Fi came up, the app opened or the switch went on); a newer request replaces a waiting one. */
  fun checkHomeNowSoon(context: Context) {
    val s = HomeWatchStore.load(context).settings
    if (s.home == null || !HomeNow.served(s.share, s.homeNow)) return
    WorkManager.getInstance(context).enqueueUniqueWork(
      HOME_NOW_SOON_WORK,
      ExistingWorkPolicy.REPLACE,
      OneTimeWorkRequest.Builder(HomeNowSoonWorker::class.java)
        .setInitialDelay(HOME_NOW_SOON_DELAY_S, TimeUnit.SECONDS)
        .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
        .build(),
    )
  }

  private fun wifiIntent(context: Context, extra: Int): PendingIntent? = PendingIntent.getBroadcast(
    context,
    HOME_NOW_NETWORK_REQUEST,
    Intent(context, HomeNowNetworkReceiver::class.java),
    PendingIntent.FLAG_IMMUTABLE or extra,
  )

  /**
   * Asks Android to wake HomeNet when a Wi-Fi network comes up, even while HomeNet is not running. Registering the same
   * PendingIntent again replaces the old request, so the switch, the app opening and each periodic run re-arm it (a
   * reboot drops it). Android also sends it at once for a Wi-Fi already up, so only HomeNowSoonWorker answers it and that
   * worker never re-arms: no loop. Immutable: the receiver reads nothing from the intent.
   */
  fun watchWifi(context: Context, settings: HomeSettings = HomeWatchStore.load(context).settings) {
    if (HomeNow.wake(settings.home != null, settings.share, settings.homeNow) == HomeNow.Wake.DISARM) {
      unwatchWifi(context)
      return
    }
    runCatching {
      val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return
      val request = NetworkRequest.Builder().addTransportType(NetworkCapabilities.TRANSPORT_WIFI).build()
      wifiIntent(context, PendingIntent.FLAG_UPDATE_CURRENT)?.let { cm.registerNetworkCallback(request, it) }
    }
  }

  private fun unwatchWifi(context: Context) {
    runCatching {
      val pending = wifiIntent(context, PendingIntent.FLAG_NO_CREATE) ?: return
      (context.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager)?.unregisterNetworkCallback(pending)
      pending.cancel()
    }
  }

  /**
   * Checks the saved home once (one router fetch, HomeRouter.TIMEOUT_MS) and stores the answer for the home_now share.
   * [soon] (the Wi-Fi wake-up) skips a home answer confirmed moments ago on a connection that is still up.
   */
  suspend fun checkHomeNow(context: Context, soon: Boolean = false) {
    val s = HomeWatchStore.load(context).settings
    val home = s.home ?: return
    if (!HomeNow.served(s.share, s.homeNow)) return
    val started = System.currentTimeMillis()
    if (soon && HomeNow.justConfirmed(HomeWatchStore.homeNowCheck(context), started) { wifiStillUp(context, it) }) return
    recordHomeNow(context, home, homeLan(context, home), started)
  }

  /** The Wi-Fi connection with this handle is still up: Wi-Fi, not a VPN. A reconnect gets a new handle. Local lookup only. */
  @Suppress("DEPRECATION") // allNetworks: a one-shot lookup, as in homeLan
  fun wifiStillUp(context: Context, handle: Long): Boolean {
    val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return false
    val network = cm.allNetworks.firstOrNull { it.networkHandle == handle } ?: return false
    val caps = cm.getNetworkCapabilities(network) ?: return false
    return caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) && !caps.hasTransport(NetworkCapabilities.TRANSPORT_VPN)
  }

  /**
   * Every home check stores its answer for home_now; HomeWatchStore drops it unless the share is on and the home is unchanged.
   * checked_at is when the check STARTED, so a reader that saw the network change after that never takes it for the new network.
   */
  private fun recordHomeNow(context: Context, home: HomeNetwork, lan: HomeLan?, startedAt: Long) {
    runCatching { HomeWatchStore.recordHomeNow(context, home.networkId, lan?.network?.networkHandle, startedAt) }
  }

  /** The Wi-Fi network whose gateway is the saved home gateway AND answers with the saved router ID (HomeRouter); else null. */
  @Suppress("DEPRECATION") // allNetworks: a one-shot lookup from a worker, same as PlatformNetwork.lanNetwork
  suspend fun homeLan(context: Context, home: HomeNetwork): HomeLan? {
    val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return null
    val target = HomeRouter.target(home.routerUrl, home.gatewayIp) ?: return null
    for (network in cm.allNetworks) {
      val caps = cm.getNetworkCapabilities(network) ?: continue
      if (!caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) || caps.hasTransport(NetworkCapabilities.TRANSPORT_VPN)) continue
      val link = cm.getLinkProperties(network) ?: continue
      val gateway = link.routes.firstOrNull { it.isDefaultRoute && it.gateway is Inet4Address }?.gateway?.hostAddress
      val localIp = link.linkAddresses.map { it.address }.firstOrNull { it is Inet4Address && !it.isLoopbackAddress }?.hostAddress
      if (gateway != home.gatewayIp || localIp == null) continue
      val description = NameProbes.tcpFetch(target.ip, target.port, HomeRouter.request(target), HomeRouter.TIMEOUT_MS, HomeRouter.MAX_BYTES) {
        network.socketFactory.createSocket()
      }
      if (HomeRouter.matches(home, gateway, description)) return HomeLan(network, localIp)
    }
    return null
  }

  private suspend fun sweep(lan: HomeLan, ips: List<String>): Map<String, DiscoveredHostPayload> {
    val alive = ConcurrentHashMap<String, DiscoveredHostPayload>()
    TcpSweepEngine(
      hostIps = ips,
      ports = TcpProbe.DEFAULT_PORTS,
      timeoutMs = TIMEOUT_MS,
      newSocket = { lan.network.socketFactory.createSocket() },
    ) { host -> alive[host.ip] = host }.run()
    return alive
  }

  suspend fun checkWhoIsHome(context: Context) {
    val state = HomeWatchStore.load(context)
    val home = state.settings.home ?: return
    if (!state.settings.whoIsHome) return
    val started = System.currentTimeMillis()
    val lan = homeLan(context, home).also { recordHomeNow(context, home, it, started) } ?: return
    val ips = state.people.flatMap { it.ips }.filter { HomeSubnet.sameSlash24(it, lan.localIp) }.distinct()
    val alive = sweep(lan, ips)
    val now = System.currentTimeMillis()
    var changed = false
    HomeWatchStore.update(context) { s ->
      if (s.settings.home?.networkId != home.networkId) s
      else s.copy(people = s.people.map { p -> p.copy(state = Presence.next(p.state, p.ips.any { it in alive }, now)) })
        .also { changed = ChangedPing.presenceChanged(s.people, it.people) }
    }
    if (changed) ping(context, newDevice = false, presenceChanged = true)
  }

  /** Tells Halo to re-read the shares: no extras ever, Halo only, and only same-key apps may receive it. */
  fun ping(context: Context, newDevice: Boolean, presenceChanged: Boolean) {
    val intent = Intent(ChangedPing.ACTION).setPackage(ChangedPing.TARGET_PACKAGE)
    runCatching {
      ChangedPing.deliver(
        trusted = { AppLinkTarget.trustedReceiver(context, intent) },
        claim = { HomeWatchStore.claimPing(context, newDevice, presenceChanged) },
        send = { context.sendBroadcast(intent, AppLinkGuard.PERMISSION) },
      )
    }
  }

  suspend fun checkNewDevices(context: Context) {
    val state = HomeWatchStore.load(context)
    val home = state.settings.home ?: return
    if (!state.settings.newDevices) return
    val started = System.currentTimeMillis()
    val lan = homeLan(context, home).also { recordHomeNow(context, home, it, started) } ?: return
    val alive = sweep(lan, HomeSubnet.sweepHosts(lan.localIp))
    val now = System.currentTimeMillis()
    val ordered = HomeSubnet.sweepHosts(lan.localIp).mapNotNull { alive[it] }.map { NewDevices.Alive(it.ip, it.winningPort) }
    var fresh: List<NewDevices.Alert> = emptyList()
    HomeWatchStore.update(context) { s ->
      if (s.settings.home?.networkId != home.networkId || !s.settings.newDevices) return@update s
      fresh = NewDevices.find(ordered, s.known, s.alerts, lan.localIp, home.gatewayIp, now)
        .map { NewDevices.Alert(it.ip, now, NewDevices.guess(it.port), acknowledged = false) }
      s.copy(alerts = NewDevices.record(s.alerts, fresh, now), known = NewDevices.refreshKnown(s.known, alive.keys, now))
    }
    // Reverse lookup of each address that gets a notification: one UDP 53 datagram to the default gateway, 350 ms, one try. Text only.
    fresh.take(MAX_NOTIFICATIONS).forEach { notifyNewDevice(context, it, home.label, deviceName(lan, home.gatewayIp, it.ip)) }
    if (fresh.isNotEmpty()) ping(context, newDevice = true, presenceChanged = false)
  }

  fun notificationId(ip: String): Int = 0x4e440000 or (ip.hashCode() and 0xffff)

  /** What the router calls [ip], or null. Sent only to [gatewayIp] (the saved home gateway) on port 53; no other address, no ARP, no multicast. */
  private suspend fun deviceName(lan: HomeLan, gatewayIp: String, ip: String): String? = runCatching {
    DeviceNameLookup.nameFrom(
      NameProbes.udpRequest(gatewayIp, DeviceNameLookup.PORT, DeviceNameLookup.buildPtrQuery(ip, DeviceNameLookup.queryId()), DeviceNameLookup.TIMEOUT_MS, { lan.network.bindSocket(it) }, requireBind = true),
    )
  }.getOrNull()

  private fun notifyNewDevice(context: Context, alert: NewDevices.Alert, networkLabel: String, name: String?) {
    if (Build.VERSION.SDK_INT >= 33 &&
      context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
    ) return
    val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
    val builder = if (Build.VERSION.SDK_INT >= 26) {
      // The text names the device and the Wi-Fi. VISIBILITY_PRIVATE alone hides them only when the owner hides sensitive content
      // (Android shows it by default); a channel made with lockscreenVisibility PRIVATE forces the public version.
      if (nm.getNotificationChannel(CHANNEL) == null) {
        val off = nm.getNotificationChannel(OLD_CHANNEL)?.importance == NotificationManager.IMPORTANCE_NONE
        nm.createNotificationChannel(
          NotificationChannel(CHANNEL, "New devices on your Wi-Fi", if (off) NotificationManager.IMPORTANCE_NONE else NotificationManager.IMPORTANCE_DEFAULT)
            .apply { lockscreenVisibility = Notification.VISIBILITY_PRIVATE },
        )
      }
      nm.deleteNotificationChannel(OLD_CHANNEL)
      Notification.Builder(context, CHANNEL)
    } else {
      @Suppress("DEPRECATION") Notification.Builder(context)
    }
    val id = notificationId(alert.ip)
    val open = PendingIntent.getActivity(
      context,
      id,
      Intent(Intent.ACTION_VIEW, Uri.parse(DEVICES_URL)).setPackage(context.packageName),
      PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )
    val mine = PendingIntent.getBroadcast(
      context,
      id,
      Intent(context, ThisIsMineReceiver::class.java).putExtra(EXTRA_IP, alert.ip),
      PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )
    val public = (if (Build.VERSION.SDK_INT >= 26) Notification.Builder(context, CHANNEL) else @Suppress("DEPRECATION") Notification.Builder(context))
      .setSmallIcon(android.R.drawable.ic_dialog_info)
      .setContentTitle(NewDeviceNotice.PUBLIC_TITLE)
      .build()
    val notification = builder
      .setSmallIcon(android.R.drawable.ic_dialog_info)
      .setContentTitle(NewDeviceNotice.title(networkLabel))
      .setContentText(NewDeviceNotice.text(alert, name))
      .setVisibility(Notification.VISIBILITY_PRIVATE)
      .setPublicVersion(public)
      .setAutoCancel(true)
      .setContentIntent(open)
      .addAction(Notification.Action.Builder(Icon.createWithResource(context, android.R.drawable.ic_dialog_info), "This is mine", mine).build())
      .build()
    nm.notify(id, notification)
  }
}
