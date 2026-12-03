package com.opentunnel.open_tunnel_vpn

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.drawable.Icon
import android.net.VpnService
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.ParcelFileDescriptor
import android.os.SystemClock
import android.util.Log
import com.opentunnel.open_tunnel_vpn.firewall.FirewallService
import com.opentunnel.open_tunnel_vpn.engines.EngineAdapter
import com.opentunnel.open_tunnel_vpn.engines.EngineConfig
import com.opentunnel.open_tunnel_vpn.engines.EngineUnavailableException
import com.opentunnel.open_tunnel_vpn.engines.OpenVpnEngine
import com.opentunnel.open_tunnel_vpn.engines.TunnelEngine
import expo.modules.opentunnelnative.KillSwitch
import expo.modules.opentunnelnative.KillSwitchEvent
import expo.modules.opentunnelnative.ServiceContracts
import expo.modules.opentunnelnative.TunnelEventBus
import expo.modules.opentunnelnative.TunnelNotice
import expo.modules.opentunnelnative.TunnelStateRegistry
import expo.modules.opentunnelnative.TunnelStatus
import expo.modules.opentunnelnative.TrafficTicker
import expo.modules.opentunnelnative.firewall.FirewallContract
import expo.modules.opentunnelnative.firewall.FirewallHandover
import expo.modules.opentunnelnative.firewall.FirewallStartPolicy
import expo.modules.opentunnelnative.firewall.FirewallStore
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicLong

/**
 * The app's own VpnService host — package `com.opentunnel.open_tunnel_vpn`,
 * exactly what the manifest declaration `.OpenTunnelVpnService` resolves to
 * (plan §4.4; the Flutter snapshot block at commit a8cf6e9 is the manifest
 * source of truth).
 *
 * Roles:
 *  - standalone: foreground-service duties — notification channel, ongoing
 *    notice, the API 34+ `specialUse` type; started via the module's FGS
 *    hand-off, and `startForeground()` is called before any engine work so
 *    the 5-second window can never be missed.
 *  - hosted path: when an engine declares `hostsThroughAppService` (the
 *    future licensed OpenVPN core), this service builds the tun interface
 *    itself, including the IPv6 leak blackhole and the kill switch, and
 *    hands the descriptor to the engine.
 *  - controller path: the pinned WireGuard GoBackend hosts its own service
 *    (verified in the artifact); this service keeps the FGS, routes engine
 *    state into the shared registry/event bus, and governs the ticker.
 *
 * The VpnService bypass opt-out is never called here or anywhere else
 * (AGENTS rule #3).
 * POST_NOTIFICATIONS on Android 13+ is requested at runtime from the UI
 * process; a denial never blocks the tunnel.
 */
class OpenTunnelVpnService : VpnService() {

  // Volatile: engine threads read it when they post a status, and the stop executor reads it too.
  @Volatile private var engine: TunnelEngine? = null
  private val main = Handler(Looper.getMainLooper())

  // Engine stop waits up to 3 s for the OpenVPN engine's down-latch; on the
  // main thread that stall queued a repeated power-off tap behind the latch
  // (the multiple-taps bug). One executor thread keeps the stop steps in
  // order, and the main thread returns right after posting `disconnecting`.
  // The stop tail must also lose to a newer start (the app's relay switch
  // runs stop and start back to back): each start claims a generation, and
  // a stop run whose generation a start replaced skips its tail.
  private val stopExecutor by lazy { Executors.newSingleThreadExecutor() }

  /** Bumped when a start claims the tunnel, before any engine work. */
  private val startGeneration = AtomicLong(0)

  /** Generation of the stop run in flight; null when none owns the shutdown.
   * Replaced, never ignored, when a newer start made the in-flight run
   * stale — so a fresh stop tap always stops the current tunnel. */
  private var stopRunGeneration: Long? = null

  /** Serializes generation claims: a stop run's tail vs a newer start's claim. */
  private val stateLock = Any()

  // The firewall lives in the :firewall process and shares only this store (plan Task 6).
  private val firewallStore by lazy { FirewallStore(this) }

  /** True once this service stopped a running firewall to take the VPN slot; it is given back when the engine ends. */
  private var firewallStopped = false
  private var pendingStart: Runnable? = null
  // A hold means the app is moving to another relay: the firewall returns only when the hold really ends,
  // since a new START removes this Runnable and keeps firewallStopped.
  private val release = Runnable {
    restoreFirewall()
    stopForegroundCompat()
    stopSelf()
  }

  private var killSwitchEnabled = false
  private var armed = false
  private var blockFd: ParcelFileDescriptor? = null
  // Set when an engine starts while the block is held: its establish() may have replaced the block interface.
  private var engineStartedSinceBlock = false
  private val killSwitchPrefs by lazy { getSharedPreferences(KILL_SWITCH_PREFS, MODE_PRIVATE) }
  private val statusListener = object : TunnelEventBus.Listener {
    override fun onStatus(state: String, message: String?, code: String?) {
      // TunnelEventBus calls this on the poster's thread, so `engine` is the engine the status speaks for; a relay switch
      // handled before the post runs has replaced it, and a null one is the service's own post or a cleared engine (KillSwitch.fromCurrentEngine).
      val postedBy = engine
      main.post {
        val step = KillSwitch.onEngineStatus(armed, killSwitchEnabled, postedBy, engine, state) ?: return@post
        setArmed(step.armed)
        if (step.release) releaseBlock()
      }
    }

    override fun onTraffic(bytesIn: Long, bytesOut: Long, connectedDurationSec: Long) = Unit
  }

  override fun onCreate() {
    super.onCreate()
    TunnelStateRegistry.attach(this)
    ensureChannel()
    // A fresh process (Always-on restart, boot) remembers that the user still wanted the tunnel.
    armed = runCatching { killSwitchPrefs.getBoolean(KEY_ARMED, false) }.getOrDefault(false)
    killSwitchEnabled = armed
    TunnelEventBus.add(statusListener)
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    // Foreground guarantee first — the 5-second window is never raced by
    // engine setup.
    main.removeCallbacks(release)
    startForegroundNow()
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) TunnelStateRegistry.setLockdown(isAlwaysOn, isLockdownEnabled)
    when (intent?.action) {
      ServiceContracts.ACTION_START -> {
        val config = parseEngineConfig(intent.getStringExtra(ServiceContracts.EXTRA_CONFIG))
        if (config == null) {
          failStart("tunnel config missing or malformed (contract field check failed)")
        } else {
          killSwitchEnabled = config.enableKillSwitch
          setArmed(KillSwitch.next(armed, killSwitchEnabled, KillSwitchEvent.START))
          if (!armed) releaseBlock()
          startTunnel(config)
        }
      }
      ServiceContracts.ACTION_STOP -> stopTunnel(startId)
      // The engine already ended on its own and reported the final state.
      ServiceContracts.ACTION_RELEASE -> {
        // Only OpenVpnEngine sends RELEASE (sessions start at 1); any other running engine is never the sender.
        val current = engine?.let { (it as? OpenVpnEngine)?.session ?: 0L }
        if (ServiceContracts.isStaleRelease(current, intent?.getLongExtra(ServiceContracts.EXTRA_ENGINE, 0L) ?: 0L)) {
          Log.i(TAG, "ignored a release from a replaced engine")
          return START_NOT_STICKY
        }
        engine?.let { runCatching { it.stop() } }
        engine = null
        TrafficTicker.stop()
        val revoked = intent?.getBooleanExtra(ServiceContracts.EXTRA_REVOKED, false) == true
        setArmed(KillSwitch.next(armed, killSwitchEnabled, if (revoked) KillSwitchEvent.ENGINE_REVOKED else KillSwitchEvent.ENGINE_ENDED))
        // Blocked: the service, its notice and the server flag stay until a relay connects or the user stops blocking.
        if (armed && holdBlock()) return START_NOT_STICKY
        setServerActive(false)
        // Android 15+ cuts a background app's network about 5 s after its last foreground service ends.
        if (intent?.getBooleanExtra(ServiceContracts.EXTRA_HOLD, false) == true) main.postDelayed(release, HOLD_MS) else release.run()
      }
      else -> {
        // No active command (e.g. a stale or system-delivered intent):
        // tear down the notice and end this instance cleanly; the registry
        // keeps its true state.
        val engineRunning = engine != null || pendingStart != null
        if (armed && !engineRunning && FirewallService.isImplicitStart(intent?.action) && holdBlock()) {
          Log.i(TAG, "system start ${intent?.action}: blocking until the user connects or stops blocking")
          if (firewallState(FirewallService.STATE_ENABLED) == "true" && firewallState(FirewallService.STATE_PAUSED) != "true") firewallStopped = true
          setServerActive(true)
          return START_NOT_STICKY
        }
        if (forwardsToFirewall(intent?.action, engineRunning, firewallState(FirewallService.STATE_ENABLED))) {
          Log.i(TAG, "system start ${intent?.action}: forwarded to the firewall")
          sendToFirewall(FirewallService.ACTION_START)
        }
        stopForegroundCompat()
        stopSelf()
      }
    }
    return START_NOT_STICKY
  }

  /** Stops a running firewall, then starts the selected engine; state transitions flow through engine
   * callbacks while failures converge on the typed error path. */
  private fun startTunnel(config: EngineConfig) {
    cancelPendingStart()
    // A start claims the tunnel up front: a stop run still in flight (its
    // engine stop can wait up to 3 s) must never report `disconnected` over
    // this start or end the service under the new engine.
    synchronized(stateLock) { startGeneration.incrementAndGet() }
    // Held before the old engine stops, so a relay switch has no gap; the new engine's interface replaces it.
    if (armed) holdBlock()
    val previous = engine
    if (previous != null) {
      engine = null
      runCatching { previous.stop() }
    }

    TunnelStateRegistry.setStatus(TunnelStatus.CONNECTING)
    TunnelEventBus.postStatus(TunnelStatus.CONNECTING, null)

    setServerActive(true)
    handOverFromFirewall { startEngine(config) }
  }

  private fun startEngine(config: EngineConfig) {
    if (blockFd != null) engineStartedSinceBlock = true
    try {
      val selected = EngineAdapter.engineFor(config.protocol, this)
      var hostFd: ParcelFileDescriptor? = null
      if (selected.hostsThroughAppService) {
        // Hosted engines own the Builder baseline: leak blackhole + DNS +
        // split app exclusions — plan §6, verbatim behavior.
        hostFd = buildHostInterface(config)
      }
      engine = selected
      val start = selected.start(config.copy(hostFd = hostFd))
      if (!start.connected) {
        failStart(start.message ?: "engine did not reach a connected state")
      }
    } catch (failure: Exception) {
      failStart(describe(failure))
    }
  }

  /**
   * A running firewall holds the VPN slot. Asks it to stop, then runs [start] once it reports stopped, or
   * after [FirewallHandover.STOP_TIMEOUT_MS] whatever it reports (stopping the firewall service outright
   * first): a server connection never fails because the firewall held the slot. A stale `running` left by a
   * dead `:firewall` process is cleared by that stop request, because the process restarts only to stop and
   * write "false"; the timeout covers the rest.
   */
  private fun handOverFromFirewall(start: () -> Unit) {
    val startedAt = SystemClock.elapsedRealtime()
    if (FirewallHandover.shouldStopFirewall(
        firewallState(FirewallService.STATE_RUNNING),
        firewallState(FirewallService.STATE_ENABLED),
      )
    ) {
      // A firewall the user paused stays off afterwards (R21); one that was on, or on its way back, returns.
      if (firewallState(FirewallService.STATE_PAUSED) != "true") firewallStopped = true
      sendToFirewall(FirewallService.ACTION_STOP)
    }
    // Polled only after the STOP: a start under way has claimed running (FirewallService.start), so it is waited out.
    val poll = object : Runnable {
      override fun run() {
        val running = firewallState(FirewallService.STATE_RUNNING)
        val now = SystemClock.elapsedRealtime()
        val timeout = FirewallHandover.STOP_TIMEOUT_MS
        if (!FirewallHandover.canStartEngine(running, now, startedAt, timeout)) {
          main.postDelayed(this, FirewallHandover.POLL_MS)
          return
        }
        pendingStart = null
        if (FirewallHandover.shouldForceStop(running, now, startedAt, timeout)) {
          Log.w(TAG, "the firewall did not stop within ${timeout} ms: stopping its service")
          runCatching { stopService(Intent(this@OpenTunnelVpnService, FirewallService::class.java)) }
            .onFailure { Log.w(TAG, "could not stop the firewall service: ${it.message}") }
        }
        start()
      }
    }
    pendingStart = poll
    poll.run()
  }

  private fun cancelPendingStart() {
    pendingStart?.let { main.removeCallbacks(it) }
    pendingStart = null
  }

  /** Gives the VPN slot back when the engine ends, if this service took it and the user still has the firewall on. */
  private fun restoreFirewall() {
    if (!firewallStopped || pendingStart != null) return
    firewallStopped = false
    if (FirewallHandover.shouldRestartAfterEngine(firewallState(FirewallService.STATE_ENABLED))) {
      sendToFirewall(FirewallService.ACTION_START)
    }
  }

  /** A failed read counts as no firewall state: a server connection never waits on a store it cannot read. */
  private fun firewallState(key: String): String? {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return null
    return runCatching { firewallStore.readState(key) }
      .onFailure { Log.w(TAG, "could not read the firewall state: ${it.message}") }
      .getOrNull()
  }

  /** The firewall refuses every start while this is "true"; it is cleared before any restore START is sent. */
  private fun setServerActive(active: Boolean) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return
    runCatching { firewallStore.writeState(FirewallContract.STATE_SERVER_ACTIVE, active.toString()) }
      .onFailure { Log.w(TAG, "could not save the server state: ${it.message}") }
  }

  private fun sendToFirewall(action: String) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return
    runCatching { startForegroundService(Intent(this, FirewallService::class.java).setAction(action)) }
      .onFailure { Log.w(TAG, "could not send $action to the firewall: ${it.message}") }
  }

  /** Tidy stop: disconnecting → engine down → disconnected, notification
   * removed, ticker stopped, service ends itself. The engine stop can block
   * up to 3 s on the OpenVPN engine's down-latch, so it runs on the stop
   * executor: the main thread only posts `disconnecting` and returns. A
   * duplicate tap for the same tunnel generation changes nothing
   * (StopPolicy) — the running run owns the engine stop and the final post —
   * while a stop for a newer generation (a start claimed the tunnel in
   * between) replaces the stale run and stops the current tunnel. */
  private fun stopTunnel(intentStartId: Int) {
    cancelPendingStart()
    setArmed(KillSwitch.next(armed, killSwitchEnabled, KillSwitchEvent.USER_STOP))
    releaseBlock()
    val requestGeneration = startGeneration.get()
    synchronized(stateLock) {
      if (!StopPolicy.shouldRunStop(stopRunGeneration, requestGeneration)) {
        return
      }
      stopRunGeneration = requestGeneration
    }
    TunnelStateRegistry.setStatus(TunnelStatus.DISCONNECTING)
    TunnelEventBus.postStatus(TunnelStatus.DISCONNECTING, null)

    stopExecutor.execute {
      var converged = false
      try {
        // A run can wait behind an earlier one (each engine stop waits up to
        // 3 s). If a start claimed the tunnel meanwhile, it has stopped the
        // engine this stop was for and `engine` is its new one: never stop
        // that. Under the lock, so a start that claims next finds no engine.
        val active = synchronized(stateLock) {
          if (ServiceContracts.stopRunOwnsEngine(startGeneration.get(), requestGeneration)) engine.also { engine = null } else null
        }
        // A stop that throws (engine still starting) must not skip the final
        // state: `disconnected` is posted either way.
        runCatching { active?.stop() }
          .onFailure {
            Log.w(TAG, "engine stop failed: ${it.javaClass.simpleName}: ${it.message?.take(200)}")
          }

        synchronized(stateLock) {
          // A start that raced this stop owns the state machine from here on
          // (it already posted `connecting` and set the server flag): the
          // tail must not report `disconnected` over it, clear the flag, or
          // end the service under the new engine.
          if (startGeneration.get() != requestGeneration) return@synchronized
          TrafficTicker.stop()
          TunnelStateRegistry.setStatus(TunnelStatus.DISCONNECTED)
          TunnelEventBus.postStatus(TunnelStatus.DISCONNECTED, null)
          setServerActive(false)
          converged = true
        }
        if (converged) {
          restoreFirewall()
          stopForegroundCompat()
          // Start-id scoped: honored when this stop was the most recent
          // intent, a no-op when a newer start keeps the service alive.
          stopSelf(intentStartId)
        }
      } finally {
        // Cleared only by the run whose claim this still is, so a replaced
        // (stale) run cannot release a newer run's marker.
        synchronized(stateLock) {
          if (stopRunGeneration == requestGeneration) stopRunGeneration = null
        }
      }
    }
  }

  /** The system revoked the VPN (another app started one, or the user
   * disconnected OS-side). The engine must not linger; state reports the
   * true (system-owned) outcome. The firewall is not restored here: another VPN holds the slot and a
   * firewall start would take it back. */
  override fun onRevoke() {
    setArmed(KillSwitch.next(armed, killSwitchEnabled, KillSwitchEvent.BLOCK_REVOKED))
    releaseBlock()
    val active = engine
    engine = null
    if (active != null) runCatching { active.stop() }
    TrafficTicker.stop()
    TunnelStateRegistry.setStatus(TunnelStatus.DISCONNECTED)
    TunnelEventBus.postStatus(TunnelStatus.DISCONNECTED, null)
    stopForegroundCompat()
    stopSelf()
  }

  override fun onDestroy() {
    TunnelEventBus.remove(statusListener)
    releaseBlock()
    main.removeCallbacks(release)
    cancelPendingStart()
    TrafficTicker.stop()
    val active = engine
    engine = null
    if (active != null) runCatching { active.stop() }
    // Revoke and a stale intent end here with the engine stopped but no stopTunnel.
    setServerActive(false)

    // Final convergence: leave the registry only on true terminal states. An
    // accepted stop run posts the final `disconnected` itself (the executor
    // finishes queued and running tasks after shutdown), so it is not doubled
    // here — `disconnecting` never stays stuck with no exit path. A
    // stale-generation run skips its tail only when a newer start claimed
    // the tunnel, and that start (or its engine) reports the next state.
    val status = TunnelStateRegistry.statusState
    synchronized(stateLock) {
      if (stopRunGeneration == null && status != TunnelStatus.DISCONNECTED && status != TunnelStatus.ERROR) {
        TunnelStateRegistry.setStatus(TunnelStatus.DISCONNECTED)
        TunnelEventBus.postStatus(TunnelStatus.DISCONNECTED, null)
      }
    }
    // Queued or running stop tasks still complete after shutdown().
    stopExecutor.shutdown()
    super.onDestroy()
  }

  /** Typed failure: `error` is terminal with a safe message (native
   * wording; never keys, certs, or config bodies — AGENTS rules #4/#5). */
  private fun failStart(message: String) {
    engine = null
    TrafficTicker.stop()
    TunnelStateRegistry.setStatus(TunnelStatus.ERROR, message)
    TunnelEventBus.postStatus(TunnelStatus.ERROR, message)
    if (armed && holdBlock()) return
    setServerActive(false)
    restoreFirewall()
    stopForegroundCompat()
    stopSelf()
  }

  /** Safe exception taxonomy: class name + guarded message text. Library
   * exceptions carry enum-typed reasons, never the config body. */
  private fun describe(failure: Exception): String {
    val detail = failure.message?.take(200)
    return if (detail.isNullOrEmpty()) {
      failure.javaClass.simpleName
    } else {
      "${failure.javaClass.simpleName}: $detail"
    }
  }

  /** Hosted-engine Builder baseline (plan §6, committed before the engine
   * exists so the kill-switch semantics stay real, not aspirational). */
  private fun buildHostInterface(config: EngineConfig): ParcelFileDescriptor {
    val builder = Builder()
    builder.setSession("TunnelWall")
    builder.setMtu(1420)

    val dnsServers =
      if (config.dnsServers.isEmpty()) listOf("1.1.1.1", "9.9.9.9") else config.dnsServers
    for (dnsServer in dnsServers) builder.addDnsServer(dnsServer)

    // IPv6 leak blackhole — always emitted (a payload that itself defines
    // IPv6 must replace this behavior when the hosted engine lands).
    builder.addAddress("fd00::1", 128)
    builder.addRoute("::", 0)

    for (appId in config.disallowedApps) builder.addDisallowedApplication(appId)

    val descriptor: ParcelFileDescriptor = builder.establish()
      ?: throw EngineUnavailableException("could not establish the tun interface")
    return descriptor
  }

  private fun setArmed(value: Boolean) {
    if (armed == value) return
    armed = value
    runCatching { killSwitchPrefs.edit().putBoolean(KEY_ARMED, value).apply() }
      .onFailure { Log.w(TAG, "could not save the kill switch state: ${it.message}") }
  }

  /** An interface that routes all traffic and is never read, so nothing leaves; the app itself stays outside to reach VPN Gate. */
  private fun holdBlock(): Boolean {
    if (KillSwitch.reusesBlock(blockFd != null, engineStartedSinceBlock)) return true
    // The new block is established before the old one closes, so a still-live old block leaves no gap.
    val stale = blockFd
    blockFd = runCatching {
      Builder()
        .setSession("TunnelWall")
        .addAddress(BLOCK_ADDRESS_V4, 32)
        .addRoute("0.0.0.0", 0)
        .addAddress(BLOCK_ADDRESS_V6, 128)
        .addRoute("::", 0)
        .addDisallowedApplication(packageName)
        .establish()
    }.onFailure { Log.w(TAG, "could not block traffic: ${it.javaClass.simpleName}") }.getOrNull()
    engineStartedSinceBlock = false
    val outcome = KillSwitch.afterEstablish(stale != null, blockFd != null)
    if (outcome.closeOld) stale?.let { runCatching { it.close() } }
    outcome.publish?.let(::publishBlocking)
    return outcome.held
  }

  private fun releaseBlock() {
    val held = blockFd ?: return
    blockFd = null
    runCatching { held.close() }
    publishBlocking(false)
  }

  private fun publishBlocking(blocking: Boolean) {
    TunnelStateRegistry.setBlocking(blocking)
    TunnelEventBus.postKillSwitch(blocking)
    runCatching { getSystemService(NotificationManager::class.java).notify(NOTIFICATION_ID, tunnelNotification()) }
  }

  /** Contract-shaped JSON → EngineConfig; malformed payloads never pass. */
  private fun parseEngineConfig(raw: String?): EngineConfig? {
    if (raw.isNullOrEmpty()) return null
    return try {
      val json = JSONObject(raw)
      EngineConfig(
        nodeId = json.getString("nodeId"),
        serverIp = json.getString("serverIp"),
        serverPort = json.getInt("serverPort"),
        protocol = json.getString("protocol"),
        configText = json.getString("configText"),
        dnsServers = jsonStringArray(json, "dnsServers"),
        enableKillSwitch = json.getBoolean("enableKillSwitch"),
        disallowedApps = jsonStringArray(json, "disallowedApps"),
      )
    } catch (parseFailure: Exception) {
      null
    }
  }

  private fun jsonStringArray(json: JSONObject, key: String): List<String> {
    val array: JSONArray = json.getJSONArray(key)
    return List(array.length()) { index -> array.getString(index) }
  }

  private fun ensureChannel() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val manager = getSystemService(NOTIFICATION_SERVICE) as NotificationManager
      val channel = NotificationChannel(
        CHANNEL_ID,
        "TunnelWall VPN",
        NotificationManager.IMPORTANCE_LOW,
      )
      channel.description = "Status of the TunnelWall VPN service."
      manager.createNotificationChannel(channel)
    }
  }

  private fun startForegroundNow() {
    val notification = tunnelNotification()
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
      startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
    } else {
      startForeground(NOTIFICATION_ID, notification)
    }
  }

  private fun tunnelNotification(): Notification {
    val openApp = PendingIntent.getActivity(
      this,
      0,
      Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
      PendingIntent.FLAG_IMMUTABLE,
    )
    val blocking = blockFd != null
    // Disconnect, or Stop blocking while blocked: both send this service its own ACTION_STOP (stopTunnel), the app buttons' path.
    val button = TunnelNotice.action(blocking)
    val stopIntent = Intent(this, OpenTunnelVpnService::class.java).setAction(button.serviceAction)
    val stop =
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        PendingIntent.getForegroundService(this, TunnelNotice.REQUEST_CODE, stopIntent, PendingIntent.FLAG_IMMUTABLE)
      } else {
        PendingIntent.getService(this, TunnelNotice.REQUEST_CODE, stopIntent, PendingIntent.FLAG_IMMUTABLE)
      }
    val action = Notification.Action.Builder(Icon.createWithResource(this, R.mipmap.ic_launcher), button.label, stop)
    // Android 12+: the phone must be unlocked before Disconnect or Stop blocking runs from the lock screen.
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) action.setAuthenticationRequired(button.authenticationRequired)
    val builder =
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        Notification.Builder(this, CHANNEL_ID)
      } else {
        Notification.Builder(this)
      }
    return builder
      .setContentTitle("TunnelWall")
      .setContentText(TunnelNotice.text(blocking))
      .setSmallIcon(R.mipmap.ic_launcher)
      .setContentIntent(openApp)
      .addAction(action.build())
      .setOngoing(true)
      .build()
  }

  private fun stopForegroundCompat() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
      stopForeground(STOP_FOREGROUND_REMOVE)
    } else {
      @Suppress("DEPRECATION")
      stopForeground(true)
    }
  }

  companion object {
    /**
     * Always-on and the boot start reach this service, the first `android.net.VpnService` filter in the manifest,
     * not FirewallService. They belong to the firewall when no server engine runs and its switch is on.
     */
    fun forwardsToFirewall(action: String?, engineRunning: Boolean, enabled: String?): Boolean =
      FirewallService.isImplicitStart(action) && !engineRunning && FirewallStartPolicy.startOnNullAction(enabled)

    private const val TAG = "OpenTunnelVpnService"
    private const val CHANNEL_ID = "tunnel"
    private const val NOTIFICATION_ID = 1
    // Covers the app's relay refetch and probe sweep after a drop.
    private const val HOLD_MS = 60_000L
    private const val KILL_SWITCH_PREFS = "kill_switch"
    private const val KEY_ARMED = "armed"
    // Not 10.0.0.0/8 (a common LAN) and not the firewall's 100.127.222.0/24.
    private const val BLOCK_ADDRESS_V4 = "100.127.223.1"
    private const val BLOCK_ADDRESS_V6 = "fd00::2"
  }
}
