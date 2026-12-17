package expo.modules.opentunnelnative

import android.Manifest
import android.app.Activity
import android.app.ActivityManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.net.Uri
import android.net.VpnService
import android.net.wifi.WifiInfo
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.DocumentsContract
import android.provider.Settings
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.opentunnelnative.core.SealedExport
import expo.modules.opentunnelnative.firewall.DataUseReader
import expo.modules.opentunnelnative.firewall.FirewallContract
import expo.modules.opentunnelnative.firewall.FirewallRule
import expo.modules.opentunnelnative.firewall.FirewallStore
import expo.modules.opentunnelnative.firewall.LogFilter
import expo.modules.opentunnelnative.firewall.PrivateDns
import kotlinx.coroutines.CancellableContinuation
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import java.io.IOException
import java.io.InputStream
import kotlin.coroutines.resume
import org.json.JSONArray
import org.json.JSONObject

private const val EVENT_STATUS_CHANGED = "onStatusChanged"
private const val EVENT_TRAFFIC_UPDATE = "onTrafficUpdate"
private const val EVENT_KILL_SWITCH_CHANGED = "onKillSwitchChanged"
private const val EVENT_NETWORK_CHANGED = "onNetworkChanged"

private const val ERR_INVALID_CONFIG = "ERR_INVALID_CONFIG"
private const val ERR_INVALID_PARAMS = "ERR_INVALID_PARAMS"
private const val ERR_NO_CONTEXT = "ERR_NO_CONTEXT"
private const val ERR_SERVICE_START_FAILED = "ERR_SERVICE_START_FAILED"
private const val ERR_PROBE_FAILED = "ERR_PROBE_FAILED"
private const val ERR_FIREWALL_NOT_SUPPORTED = "ERR_FIREWALL_NOT_SUPPORTED"
private const val ERR_FIREWALL_FAILED = "ERR_FIREWALL_FAILED"
private const val ERR_NOT_SUPPORTED = "ERR_NOT_SUPPORTED"
private const val ERR_LINK_FAILED = "ERR_LINK_FAILED"
private const val ERR_BACKUP_FAILED = "ERR_BACKUP_FAILED"
private const val ERR_BACKUP_FORMAT = "ERR_BACKUP_FORMAT"
private const val ERR_BACKUP_NEWER = "ERR_BACKUP_NEWER"
private const val VPN_CONSENT_REQUEST = 0x0715
private const val SAVE_SEALED_REQUEST = 0x0716
private const val PICK_SEALED_REQUEST = 0x0717

/** Validated tunnel config — handed to the service as JSON in the intent
 * extra; `configText` reaches the engine byte-for-byte. The module never
 * writes it to disk (privacy rule #5); see OpenVpnEngine for ics-openvpn's
 * own profile file, which it deletes. */
internal data class NormalizedTunnelConfig(
  val nodeId: String,
  val serverIp: String,
  val serverPort: Int,
  val protocol: String,
  val configText: String,
  val dnsServers: List<String>,
  val enableKillSwitch: Boolean,
  val disallowedApps: List<String>,
)

/** A VPN consent dialog in flight: [start] runs once Android allows the VPN, [what] names it in errors. */
private class PendingConsent(
  val promise: Promise,
  val what: String,
  val deniedMessage: String,
  val start: () -> Unit,
)

internal sealed interface ConfigParseResult {
  data class Ok(val config: NormalizedTunnelConfig) : ConfigParseResult
  data class Invalid(val message: String) : ConfigParseResult
}

/**
 * Expo Modules API bridge for the OpenTunnel VPN host (plan §4.2). Factory
 * pattern follows `netlens-core`: blocking work runs on dedicated coroutine
 * dispatchers, and every emitted event is marshalled onto the main thread
 * before it reaches JS.
 */
class OpenTunnelNativeModule : Module() {

  private val moduleScope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
  private var busListener: TunnelEventBus.Listener? = null
  @Volatile
  private var pendingConsent: PendingConsent? = null

  @Volatile
  private var firewallStoreInstance: FirewallStore? = null

  private var networkCallback: ConnectivityManager.NetworkCallback? = null
  private var networkWatchManager: ConnectivityManager? = null
  @Volatile
  private var lastNetwork: Map<String, Any?>? = null

  // B2: the system file picker in flight, and a picked sealed file held (still sealed) until it is opened or cancelled.
  @Volatile
  private var pendingDocument: CancellableContinuation<Uri?>? = null
  @Volatile
  private var pickedSealed: ByteArray? = null

  private fun startTunnelService(config: NormalizedTunnelConfig) {
    val context = appContext.reactContext ?: throw IllegalStateException("React context unavailable")
    TunnelStateRegistry.setStatus(TunnelStatus.CONNECTING)
    TunnelEventBus.postStatus(TunnelStatus.CONNECTING, null)
    val serviceIntent = Intent().apply {
      setClassName(context, ServiceContracts.SERVICE_CLASS_NAME)
      setAction(ServiceContracts.ACTION_START)
      putExtra(ServiceContracts.EXTRA_CONFIG, configJson(config))
    }
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      context.startForegroundService(serviceIntent)
    } else {
      context.startService(serviceIntent)
    }
  }

  override fun definition() = ModuleDefinition {
    Name("OpenTunnelNative")

    Events(EVENT_STATUS_CHANGED, EVENT_TRAFFIC_UPDATE, EVENT_KILL_SWITCH_CHANGED, EVENT_NETWORK_CHANGED)

    // The JS runtime starts only when the app is opened, so this is the "app opened" heartbeat.
    OnCreate {
      appContext.reactContext?.applicationContext?.let { context ->
        TunnelStateRegistry.attach(context)
        moduleScope.launch(Dispatchers.IO) { TunnelLinkStore.heartbeat(context, System.currentTimeMillis()) }
      }
    }

    OnStartObserving {
      val listener = object : TunnelEventBus.Listener {
        override fun onStatus(state: String, message: String?, code: String?) {
          moduleScope.launch {
            // `code` is part of the JS contract only when the failure carries
            // one; the key is omitted otherwise (VpnStatusPayload).
            val payload =
              if (code == null) {
                mapOf("state" to state, "message" to message)
              } else {
                mapOf("state" to state, "message" to message, "code" to code)
              }
            postEvent(EVENT_STATUS_CHANGED, payload)
          }
        }

        override fun onKillSwitch(blocking: Boolean) {
          moduleScope.launch { postEvent(EVENT_KILL_SWITCH_CHANGED, mapOf("blocking" to blocking)) }
        }

        override fun onTraffic(bytesIn: Long, bytesOut: Long, connectedDurationSec: Long) {
          moduleScope.launch {
            postEvent(
              EVENT_TRAFFIC_UPDATE,
              mapOf(
                "bytesIn" to bytesIn,
                "bytesOut" to bytesOut,
                "connectedDurationSec" to connectedDurationSec,
              ),
            )
          }
        }
      }
      busListener = listener
      TunnelEventBus.add(listener)
    }

    OnActivityResult { _, payload ->
      if (payload.requestCode == SAVE_SEALED_REQUEST || payload.requestCode == PICK_SEALED_REQUEST) {
        val waiting = pendingDocument ?: return@OnActivityResult
        pendingDocument = null
        // Null on cancel: nothing is written or read without a place the owner picked.
        if (waiting.isActive) waiting.resume(payload.data?.data?.takeIf { payload.resultCode == Activity.RESULT_OK })
        return@OnActivityResult
      }
      if (payload.requestCode != VPN_CONSENT_REQUEST) return@OnActivityResult
      val pending = pendingConsent ?: return@OnActivityResult
      pendingConsent = null
      if (payload.resultCode != Activity.RESULT_OK) {
        pending.promise.reject(ERR_SERVICE_START_FAILED, pending.deniedMessage, null)
        return@OnActivityResult
      }
      // The firewall start saves its switch to SQLite, so the continuation runs off the main thread.
      moduleScope.launch(Dispatchers.IO) {
        try {
          pending.start()
          pending.promise.resolve(null)
        } catch (error: Exception) {
          pending.promise.reject(ERR_SERVICE_START_FAILED, "${pending.what} start failed: ${error.javaClass.name}", error)
        }
      }
    }

    // The traffic meter is only on the home screen: it runs while JS listens for it and rests while the app is behind others.
    OnStartObserving(EVENT_TRAFFIC_UPDATE) { TrafficTicker.setListening(true) }

    OnStopObserving(EVENT_TRAFFIC_UPDATE) { TrafficTicker.setListening(false) }

    OnActivityEntersForeground { TrafficTicker.setVisible(true) }

    OnActivityEntersBackground { TrafficTicker.setVisible(false) }

    OnDestroy {
      TrafficTicker.setListening(false)
      TrafficTicker.setVisible(false)
      stopNetworkWatch()
      busListener?.let { TunnelEventBus.remove(it) }
      busListener = null
      moduleScope.cancel()
    }

    /**
     * Single TCP connect measurement for relay ranking. Refused, timeout
     * and unreachable all resolve null (a refused relay port means the relay
     * is down); the prober keeps the static VPN Gate ping as fallback.
     */
    AsyncFunction("tcpProbe") { ip: String, port: Int, timeoutMs: Int, promise: Promise ->
      if (port !in 1..65535) {
        promise.reject(ERR_INVALID_PARAMS, "port must be 1..65535", null)
      } else if (timeoutMs !in 1..15000) {
        promise.reject(ERR_INVALID_PARAMS, "timeoutMs must be 1..15000", null)
      } else {
        moduleScope.launch {
          try {
            val rttMs = withContext(Dispatchers.IO) {
              NativeTcpProbe.connect(ip.trim(), port, timeoutMs)
            }
            promise.resolve(rttMs)
          } catch (error: kotlinx.coroutines.CancellationException) {
            promise.reject(ERR_PROBE_FAILED, "TCP probe cancelled", error)
          } catch (error: Exception) {
            promise.reject(
              ERR_PROBE_FAILED,
              "TCP probe failed (transport): ${error.javaClass.name}",
              error,
            )
          }
        }
      }
    }

    /**
     * Handed-off tunnel start (plan §4.1 "resolves once handed to the
     * service"): validates the payload, routes by protocol sniff,
     * requires the VPN consent up front, then starts the FGS host.
     */
    AsyncFunction("startTunnel") { config: Map<String, Any?>, promise: Promise ->
      val reactContext = appContext.reactContext
      if (reactContext == null) {
        promise.reject(ERR_NO_CONTEXT, "React context unavailable", null)
      } else {
        moduleScope.launch {
          try {
            val normalized = when (val parse = parseTunnelConfig(config)) {
              is ConfigParseResult.Invalid -> {
                promise.reject(ERR_INVALID_CONFIG, parse.message, null)
                return@launch
              }
              is ConfigParseResult.Ok -> parse.config
            }

            // Protocol routing is payload-derived (AGENTS rule #1): the
            // declared protocol must agree with the sniffed payload.
            val sniffed = VpnPayload.detectProtocol(normalized.configText)
            if (sniffed != normalized.protocol) {
              promise.reject(
                ERR_INVALID_CONFIG,
                "declared protocol ${normalized.protocol} does not match the $sniffed payload",
                null,
              )
              return@launch
            }

            // VPN consent first, from the current activity so the dialog
            // stays on top; OnActivityResult continues the start.
            val prepareIntent = VpnService.prepare(reactContext)
            if (prepareIntent != null) {
              askVpnConsent(
                prepareIntent,
                PendingConsent(promise, "tunnel", "Android didn't allow the VPN. Tap a server to try again.") {
                  startTunnelService(normalized)
                },
                "Open TunnelWall and tap the server again.",
              )
              return@launch
            }

            startTunnelService(normalized)
            promise.resolve(null)
          } catch (error: Exception) {
            promise.reject(
              ERR_SERVICE_START_FAILED,
              "tunnel start failed: ${error.javaClass.name}",
              error,
            )
          }
        }
      }
    }

    AsyncFunction("stopTunnel") { promise: Promise ->
      val reactContext = appContext.reactContext
      if (reactContext == null) {
        promise.reject(ERR_NO_CONTEXT, "React context unavailable", null)
      } else {
        moduleScope.launch {
          try {
            TunnelStateRegistry.setStatus(TunnelStatus.DISCONNECTING)
            TunnelEventBus.postStatus(TunnelStatus.DISCONNECTING, null)

            val intent = Intent().apply {
              setClassName(reactContext, ServiceContracts.SERVICE_CLASS_NAME)
              setAction(ServiceContracts.ACTION_STOP)
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
              reactContext.startForegroundService(intent)
            } else {
              reactContext.startService(intent)
            }
            promise.resolve(null)
          } catch (error: Exception) {
            promise.reject(
              ERR_SERVICE_START_FAILED,
              "tunnel stop failed: ${error.javaClass.name}",
              error,
            )
          }
        }
      }
    }

    AsyncFunction("getState") { promise: Promise ->
      promise.resolve(TunnelStateRegistry.statusState)
    }

    AsyncFunction("getKillSwitchStatus") { promise: Promise ->
      promise.resolve(
        mapOf(
          "blocking" to TunnelStateRegistry.blocking,
          "alwaysOn" to TunnelStateRegistry.alwaysOn,
          "lockdown" to TunnelStateRegistry.lockdown,
        ),
      )
    }

    /**
     * Deep link to the system VPN sheet (Always-On + Block-without-VPN
     * toggles live there). Resolves whether opening actually worked — a
     * denial of POST_NOTIFICATIONS has no bearing on this.
     */
    AsyncFunction("openSystemVpnSettings") { promise: Promise ->
      val reactContext = appContext.reactContext
      if (reactContext == null) {
        promise.reject(ERR_NO_CONTEXT, "React context unavailable", null)
      } else {
        val intent =
          Intent(Settings.ACTION_VPN_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        var started = false
        try {
          reactContext.startActivity(intent)
          started = true
        } catch (error: Exception) {
          started = false
        }
        promise.resolve(started)
      }
    }

    /**
     * Watches the phone's own (non-VPN) network for Trusted Wi-Fi. Android 12+ only: the SSID and BSSID arrive in the
     * callback only with FLAG_INCLUDE_LOCATION_INFO, and only while the app holds location permission.
     */
    AsyncFunction("startNetworkWatch") { promise: Promise ->
      val context = appContext.reactContext?.applicationContext
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
        promise.reject(ERR_NOT_SUPPORTED, "Trusted Wi-Fi needs Android 12 or newer.", null)
      } else if (context == null) {
        promise.reject(ERR_NO_CONTEXT, "React context unavailable", null)
      } else {
        try {
          startNetworkWatch(context)
          promise.resolve(null)
        } catch (error: Exception) {
          promise.reject(ERR_SERVICE_START_FAILED, "network watch failed: ${error.javaClass.name}", error)
        }
      }
    }

    AsyncFunction("stopNetworkWatch") { promise: Promise ->
      stopNetworkWatch()
      promise.resolve(null)
    }

    AsyncFunction("publishShield") { on: Boolean, untrustedNow: Boolean, promise: Promise ->
      val context = appContext.reactContext?.applicationContext
      if (context == null) {
        promise.reject(ERR_NO_CONTEXT, "React context unavailable", null)
      } else {
        moduleScope.launch(Dispatchers.IO) {
          try {
            TunnelLinkStore.publishShield(context, on, untrustedNow, System.currentTimeMillis())
            promise.resolve(null)
          } catch (error: Exception) {
            promise.reject(ERR_LINK_FAILED, "Shields state not shared: ${error.javaClass.name}", error)
          }
        }
      }
    }

    /** HomeNet's home_now row for "Trust my home Wi-Fi as HomeNet sees it"; null for any failure (the TS decision fails closed). */
    AsyncFunction("readHomeNow") { promise: Promise ->
      val context = appContext.reactContext?.applicationContext
      if (context == null) {
        promise.resolve(null)
      } else {
        moduleScope.launch(Dispatchers.IO) {
          promise.resolve(runCatching { HomeNowLink.read(context) }.getOrNull())
        }
      }
    }

    /** Whether the active network is metered, so the automatic relay-list refresh can wait; null when it cannot be read. */
    AsyncFunction("isNetworkMetered") { promise: Promise ->
      val context = appContext.reactContext?.applicationContext
      promise.resolve(runCatching { context?.getSystemService(ConnectivityManager::class.java)?.isActiveNetworkMetered }.getOrNull())
    }

    AsyncFunction("getFirewallStatus") { promise: Promise ->
      firewall(promise) { context ->
        val store = firewallStore(context)
        promise.resolve(
          mapOf(
            "enabled" to (store.readState(FirewallContract.STATE_ENABLED) == "true"),
            "running" to firewallLive(store, context, FirewallContract.STATE_RUNNING),
            "paused" to firewallLive(store, context, FirewallContract.STATE_PAUSED),
            "usageAccess" to DataUseReader.hasUsageAccess(context),
            "privateDns" to PrivateDns.read(context.contentResolver),
          ),
        )
      }
    }

    /**
     * The switch is saved before the start intent (the service's implicit-start gate reads it), and a
     * start waits for the VPN consent. A server connection owns the VPN slot, so the start is refused then.
     */
    AsyncFunction("setFirewallEnabled") { on: Boolean, promise: Promise ->
      firewall(promise) { context ->
        val store = firewallStore(context)
        if (!on) {
          store.writeState(FirewallContract.STATE_ENABLED, "false")
          sendToFirewall(context, FirewallContract.ACTION_STOP)
          promise.resolve(null)
          return@firewall
        }
        if (rejectIfServerConnected(promise)) return@firewall
        val start = {
          store.writeState(FirewallContract.STATE_ENABLED, "true")
          try {
            sendToFirewall(context, FirewallContract.ACTION_START)
          } catch (error: Exception) {
            // A start that never left must not leave the switch on: an Always-on start would run the firewall later.
            runCatching { store.writeState(FirewallContract.STATE_ENABLED, "false") }.onFailure(error::addSuppressed)
            throw error
          }
        }
        val prepareIntent = VpnService.prepare(context)
        if (prepareIntent == null) {
          start()
          promise.resolve(null)
        } else {
          askVpnConsent(
            prepareIntent,
            PendingConsent(promise, "firewall", "Android didn't allow the VPN. Turn the firewall on to try again.", start),
            "Open TunnelWall and turn the firewall on again.",
          )
        }
      }
    }

    AsyncFunction("setPaused") { paused: Boolean, promise: Promise ->
      firewall(promise) { context ->
        val store = firewallStore(context)
        if (paused) {
          if (firewallLive(store, context, FirewallContract.STATE_RUNNING)) {
            sendToFirewall(context, FirewallContract.ACTION_PAUSE)
          }
        } else if (firewallLive(store, context, FirewallContract.STATE_PAUSED)) {
          if (rejectIfServerConnected(promise)) return@firewall
          sendToFirewall(context, FirewallContract.ACTION_RESUME)
        }
        promise.resolve(null)
      }
    }

    /** Every installed app that can use the network, one entry per UID, with its rule (allow when it has none). */
    AsyncFunction("getAppRules") { promise: Promise ->
      firewall(promise) { context ->
        val pm = context.packageManager
        promise.resolve(installedAppRules(context, firewallStore(context).rules(android.os.Process.myUid()) { pm.getPackagesForUid(it) }))
      }
    }

    AsyncFunction("setAppRule") { uid: Int, rule: String, promise: Promise ->
      firewall(promise) { context ->
        val parsed = FirewallContract.parseRule(rule)
        if (!FirewallContract.canSetRule(uid, android.os.Process.myUid()) || parsed == null) {
          promise.reject(ERR_INVALID_PARAMS, "uid must be another app's and rule must be a firewall rule name", null)
          return@firewall
        }
        val store = firewallStore(context)
        val pkg = context.packageManager.getPackagesForUid(uid)?.firstOrNull() ?: "uid:$uid"
        store.setRule(uid, pkg, parsed)
        if (firewallLive(store, context, FirewallContract.STATE_RUNNING)) {
          sendToFirewall(context, FirewallContract.ACTION_RELOAD)
        }
        promise.resolve(null)
      }
    }

    AsyncFunction("getActivityLog") { uid: Int?, blockedOnly: Boolean, limit: Int, promise: Promise ->
      firewall(promise) { context ->
        if (!FirewallContract.isLogLimitValid(limit)) {
          promise.reject(ERR_INVALID_PARAMS, "limit must be 1..${FirewallContract.MAX_LOG_LIMIT}", null)
          return@firewall
        }
        promise.resolve(
          firewallStore(context).log(LogFilter(uid, blockedOnly), limit).map {
            mapOf(
              "timestampMs" to it.timestampMs,
              "uid" to it.uid,
              "pkg" to it.pkg,
              "proto" to it.proto,
              "dst" to it.dst,
              "dstPort" to it.dstPort,
              "domain" to it.domain,
              "bytesOut" to it.bytesOut,
              "bytesIn" to it.bytesIn,
              "verdict" to it.verdict.name,
            )
          },
        )
      }
    }

    AsyncFunction("clearActivityLog") { promise: Promise ->
      firewall(promise) { context ->
        firewallStore(context).clearLog()
        promise.resolve(null)
      }
    }

    /** Empty without the Usage access grant (the status says whether it is held), never invented rows. */
    AsyncFunction("getDataUse") { sinceMs: Double, promise: Promise ->
      firewall(promise) { context ->
        val rows = if (DataUseReader.hasUsageAccess(context)) {
          val now = System.currentTimeMillis()
          require(sinceMs >= 0 && sinceMs <= now) { "sinceMs must be between 0 and now" }
          DataUseReader.rows(DataUseReader.query(context, sinceMs.toLong(), now))
        } else {
          emptyList()
        }
        promise.resolve(rows.map { mapOf("uid" to it.uid, "wifiBytes" to it.wifiBytes, "cellBytes" to it.cellBytes) })
      }
    }

    AsyncFunction("openUsageAccessSettings") { promise: Promise ->
      firewall(promise) { context ->
        context.startActivity(Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        promise.resolve(null)
      }
    }

    /**
     * B2 "Export my settings": seals the settings JSON with the owner's passphrase (SealedExport: PBKDF2-HMAC-SHA256, 600,000
     * rounds, AES-256-GCM), then writes it only where the owner picks in the system file picker. False when nothing was
     * picked. The passphrase, the JSON and the file are never logged or kept.
     */
    AsyncFunction("saveSealedExport") { json: String, passphrase: String, fileName: String, promise: Promise ->
      val context = appContext.reactContext?.applicationContext
      if (context == null) {
        promise.reject(ERR_NO_CONTEXT, "React context unavailable", null)
      } else if (passphrase.length < SealedExport.MIN_PASSPHRASE_CHARS) {
        promise.reject(ERR_INVALID_PARAMS, "The passphrase needs at least ${SealedExport.MIN_PASSPHRASE_CHARS} characters.", null)
      } else {
        moduleScope.launch {
          val sealed = try {
            withContext(Dispatchers.Default) { seal(json, passphrase) }
          } catch (error: Exception) {
            promise.reject(ERR_BACKUP_FAILED, "settings not sealed: ${error.javaClass.name}", null)
            return@launch
          }
          val intent = Intent(Intent.ACTION_CREATE_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            .setType("application/octet-stream")
            .putExtra(Intent.EXTRA_TITLE, safeFileName(fileName))
          val uri = try {
            awaitDocument(intent, SAVE_SEALED_REQUEST)
          } catch (error: Exception) {
            promise.reject(ERR_NO_CONTEXT, "Open TunnelWall and tap Export again.", null)
            return@launch
          }
          if (uri == null) {
            promise.resolve(false)
            return@launch
          }
          withContext(Dispatchers.IO) {
            try {
              context.contentResolver.openOutputStream(uri, "wt")?.use { it.write(sealed) } ?: throw IOException("no stream")
              promise.resolve(true)
            } catch (error: Exception) {
              // The picker already made the file: don't leave an empty or half-written one behind.
              runCatching { DocumentsContract.deleteDocument(context.contentResolver, uri) }
              promise.reject(ERR_BACKUP_FAILED, "file not written: ${error.javaClass.name}", null)
            }
          }
        }
      }
    }

    /**
     * B2 import, step 1: the owner picks a file; only its header is checked (ours, not newer, sane parameters) and the still
     * sealed bytes are held for openSealedImport. False when nothing was picked. Nothing on the phone changes here.
     */
    AsyncFunction("pickSealedImport") { promise: Promise ->
      val context = appContext.reactContext?.applicationContext
      if (context == null) {
        promise.reject(ERR_NO_CONTEXT, "React context unavailable", null)
      } else {
        pickedSealed = null
        moduleScope.launch {
          val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*")
          val uri = try {
            awaitDocument(intent, PICK_SEALED_REQUEST)
          } catch (error: Exception) {
            promise.reject(ERR_NO_CONTEXT, "Open TunnelWall and tap Import again.", null)
            return@launch
          }
          if (uri == null) {
            promise.resolve(false)
            return@launch
          }
          withContext(Dispatchers.IO) {
            val bytes = try {
              context.contentResolver.openInputStream(uri)?.use { readAtMost(it, SealedExport.MAX_FILE_BYTES + 1) }
                ?: throw IOException("no stream")
            } catch (error: Exception) {
              promise.reject(ERR_BACKUP_FAILED, "file not read: ${error.javaClass.name}", null)
              return@withContext
            }
            when (SealedExport.inspect(bytes)) {
              is SealedExport.Inspected.Ok -> {
                pickedSealed = bytes
                promise.resolve(true)
              }
              is SealedExport.Inspected.Newer -> promise.reject(ERR_BACKUP_NEWER, "made by a newer TunnelWall", null)
              else -> promise.reject(ERR_BACKUP_FORMAT, "not a TunnelWall settings file", null)
            }
          }
        }
      }
    }

    /**
     * B2 import, step 2: opens the held file with the passphrase. The GCM tag is checked over the whole file before any byte
     * is returned; null means a wrong passphrase or a changed file, and the file stays held so the owner can try again.
     * The JSON goes back to the app, which shows counts and changes nothing until the owner taps Apply.
     */
    AsyncFunction("openSealedImport") { passphrase: String, promise: Promise ->
      val file = pickedSealed
      if (file == null) {
        promise.reject(ERR_BACKUP_FAILED, "Pick the file again.", null)
      } else {
        moduleScope.launch(Dispatchers.Default) {
          val chars = passphrase.toCharArray()
          try {
            when (val opened = SealedExport.open(file, chars)) {
              is SealedExport.Opened.Ok -> {
                val text = String(opened.plaintext, Charsets.UTF_8)
                opened.plaintext.fill(0)
                if (pickedSealed === file) pickedSealed = null
                promise.resolve(text)
              }
              is SealedExport.Opened.WrongPassphraseOrChanged -> promise.resolve(null)
              is SealedExport.Opened.Newer -> promise.reject(ERR_BACKUP_NEWER, "made by a newer TunnelWall", null)
              else -> promise.reject(ERR_BACKUP_FORMAT, "not a TunnelWall settings file", null)
            }
          } catch (error: Exception) {
            promise.reject(ERR_BACKUP_FAILED, "file not opened: ${error.javaClass.name}", null)
          } finally {
            chars.fill('\u0000')
          }
        }
      }
    }

    AsyncFunction("cancelSealedImport") { promise: Promise ->
      pickedSealed = null
      promise.resolve(null)
    }
  }

  private fun seal(json: String, passphrase: String): ByteArray {
    val plaintext = json.toByteArray(Charsets.UTF_8)
    val chars = passphrase.toCharArray()
    try {
      return SealedExport.seal(plaintext, chars)
    } finally {
      plaintext.fill(0)
      chars.fill('\u0000')
    }
  }

  /** Opens the system file picker from the current activity; null when the owner backs out. */
  private suspend fun awaitDocument(intent: Intent, code: Int): Uri? = withContext(Dispatchers.Main) {
    val activity = appContext.currentActivity ?: throw IllegalStateException("no activity")
    suspendCancellableCoroutine { waiting ->
      pendingDocument?.let { if (it.isActive) it.resume(null) }
      pendingDocument = waiting
      activity.startActivityForResult(intent, code)
    }
  }

  /**
   * Runs one firewall call off the main thread behind the Android 10 gate (the firewall's app
   * attribution starts there). A thrown failure is a typed reject, never an untyped bridge error.
   */
  private fun firewall(promise: Promise, block: suspend (Context) -> Unit) {
    if (!FirewallContract.isSupported(Build.VERSION.SDK_INT)) {
      promise.reject(ERR_FIREWALL_NOT_SUPPORTED, "The firewall needs Android 10 or newer.", null)
      return
    }
    val context = appContext.reactContext?.applicationContext
    if (context == null) {
      promise.reject(ERR_NO_CONTEXT, "React context unavailable", null)
      return
    }
    moduleScope.launch(Dispatchers.IO) {
      try {
        block(context)
      } catch (error: Exception) {
        promise.reject(ERR_FIREWALL_FAILED, "firewall call failed: ${error.javaClass.name}", error)
      }
    }
  }

  private fun firewallStore(context: Context): FirewallStore =
    firewallStoreInstance ?: synchronized(this) {
      firewallStoreInstance ?: FirewallStore(context).also { firewallStoreInstance = it }
    }

  /** The `firewall_state` flag is true only while the `:firewall` process is alive. */
  private fun firewallLive(store: FirewallStore, context: Context, key: String): Boolean =
    FirewallContract.isLive(store.readState(key)) {
      val process = "${context.packageName}:firewall"
      context.getSystemService(ActivityManager::class.java).runningAppProcesses?.any { it.processName == process } == true
    }

  /** Every firewall action goes through startForegroundService: the service calls startForeground first. */
  private fun sendToFirewall(context: Context, action: String) {
    context.startForegroundService(
      Intent().apply {
        setClassName(context, FirewallContract.SERVICE_CLASS_NAME)
        setAction(action)
      },
    )
  }

  /** True after rejecting: a firewall start would take the VPN slot from the server connection. */
  private fun rejectIfServerConnected(promise: Promise): Boolean {
    if (!FirewallContract.serverHoldsSlot(TunnelStateRegistry.statusState)) return false
    promise.reject(
      ERR_SERVICE_START_FAILED,
      "The firewall can't start while you're connected to a VPN server. Disconnect, then try again.",
      null,
    )
    return true
  }

  @Suppress("DEPRECATION")
  private fun installedAppRules(context: Context, rules: Map<Int, FirewallRule>): List<Map<String, Any?>> {
    val pm = context.packageManager
    val byUid = LinkedHashMap<Int, Map<String, Any?>>()
    for (app in pm.getInstalledApplications(0)) {
      if (app.uid in byUid) continue
      if (pm.checkPermission(Manifest.permission.INTERNET, app.packageName) != PackageManager.PERMISSION_GRANTED) continue
      byUid[app.uid] = mapOf(
        "uid" to app.uid,
        "pkg" to app.packageName,
        "label" to pm.getApplicationLabel(app).toString(),
        "rule" to (rules[app.uid] ?: FirewallRule.ALLOW).name,
      )
    }
    return byUid.values.toList()
  }

  /**
   * Shows the VPN consent dialog from the current activity; [pending] continues from OnActivityResult.
   * A request still waiting is rejected as replaced.
   */
  private suspend fun askVpnConsent(prepareIntent: Intent, pending: PendingConsent, noActivityMessage: String) {
    val activity = appContext.currentActivity
    if (activity == null) {
      pending.promise.reject(ERR_NO_CONTEXT, noActivityMessage, null)
      return
    }
    pendingConsent?.promise?.reject(ERR_SERVICE_START_FAILED, "Replaced by a newer connect request.", null)
    pendingConsent = pending
    withContext(Dispatchers.Main) {
      activity.startActivityForResult(prepareIntent, VPN_CONSENT_REQUEST)
    }
  }

  @Synchronized
  private fun startNetworkWatch(context: Context) {
    if (networkCallback != null || Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return
    val connectivity = context.getSystemService(ConnectivityManager::class.java)
    val callback = object : ConnectivityManager.NetworkCallback(ConnectivityManager.NetworkCallback.FLAG_INCLUDE_LOCATION_INFO) {
      override fun onCapabilitiesChanged(network: Network, capabilities: NetworkCapabilities) {
        val wifi = capabilities.transportInfo as? WifiInfo
        emitNetwork(
          mapOf(
            "connected" to true,
            "wifi" to capabilities.hasTransport(NetworkCapabilities.TRANSPORT_WIFI),
            "ssid" to WifiIdentity.ssid(wifi?.ssid),
            "bssid" to WifiIdentity.bssid(wifi?.bssid),
            // Opaque and in memory only: without location every Wi-Fi looks alike, so a new connection must still be a new event.
            "connection" to network.networkHandle.toString(),
            // Mobile data, or a Wi-Fi the owner marked metered: the automatic relay-list refresh waits on it.
            "metered" to !capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED),
          ),
        )
      }

      override fun onLost(network: Network) {
        emitNetwork(mapOf("connected" to false, "wifi" to false, "ssid" to null, "bssid" to null, "connection" to null, "metered" to false))
      }
    }
    // The tunnel itself must never count as the phone's network.
    val request = NetworkRequest.Builder()
      .addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
      .addCapability(NetworkCapabilities.NET_CAPABILITY_NOT_VPN)
      .build()
    connectivity.registerBestMatchingNetworkCallback(request, callback, Handler(Looper.getMainLooper()))
    networkCallback = callback
    networkWatchManager = connectivity
    TunnelLinkStore.watchStarted()
  }

  @Synchronized
  private fun stopNetworkWatch() {
    val callback = networkCallback ?: return
    networkCallback = null
    TunnelLinkStore.watchStopped()
    lastNetwork = null
    runCatching { networkWatchManager?.unregisterNetworkCallback(callback) }
    networkWatchManager = null
  }

  // Signal-strength updates repeat the same network many times a minute; only a change is sent.
  private fun emitNetwork(payload: Map<String, Any?>) {
    if (payload == lastNetwork) return
    lastNetwork = payload
    moduleScope.launch { postEvent(EVENT_NETWORK_CHANGED, payload) }
  }

  /** Deliver events on the main thread (service callbacks originate off it). */
  private suspend fun postEvent(name: String, payload: Map<String, Any?>) =
    withContext(Dispatchers.Main) {
      sendEvent(name, payload)
    }

  /** Strict contract-field validation (plan §4.1). Unknown extra keys are
   * tolerated; missing/mistyped required fields are a typed rejection. */
  private fun parseTunnelConfig(raw: Map<String, Any?>): ConfigParseResult {
    val nodeId = raw["nodeId"] as? String ?: return ConfigParseResult.Invalid("nodeId missing")
    if (nodeId.isBlank()) return ConfigParseResult.Invalid("nodeId missing")

    val serverIp = raw["serverIp"] as? String ?: return ConfigParseResult.Invalid("serverIp missing")
    if (serverIp.isBlank()) return ConfigParseResult.Invalid("serverIp missing")

    val serverPortRaw = raw["serverPort"] as? Number
      ?: return ConfigParseResult.Invalid("serverPort missing")
    val serverPort = serverPortRaw.toInt()
    if (serverPort !in 1..65535) {
      return ConfigParseResult.Invalid("serverPort must be 1..65535")
    }

    val protocol = raw["protocol"] as? String ?: return ConfigParseResult.Invalid("protocol missing")
    if (protocol != VpnPayload.PROTOCOL_OPENVPN && protocol != VpnPayload.PROTOCOL_WIREGUARD) {
      return ConfigParseResult.Invalid("unknown protocol $protocol")
    }

    val configText =
      raw["configText"] as? String ?: return ConfigParseResult.Invalid("configText missing")
    if (configText.isBlank()) return ConfigParseResult.Invalid("configText empty")

    val dnsServers = stringList(raw, "dnsServers")
      ?: return ConfigParseResult.Invalid("dnsServers must be a list of strings")

    val enableKillSwitch =
      raw["enableKillSwitch"] as? Boolean
        ?: return ConfigParseResult.Invalid("enableKillSwitch must be boolean")

    val disallowedApps = stringList(raw, "disallowedApps")
      ?: return ConfigParseResult.Invalid("disallowedApps must be a list of strings")

    return ConfigParseResult.Ok(
      NormalizedTunnelConfig(
        nodeId = nodeId.trim(),
        serverIp = serverIp.trim(),
        serverPort = serverPort,
        protocol = protocol,
        configText = configText,
        dnsServers = dnsServers,
        enableKillSwitch = enableKillSwitch,
        disallowedApps = disallowedApps,
      ),
    )
  }

  private fun stringList(raw: Map<String, Any?>, key: String): List<String>? {
    val values = raw[key] as? List<*> ?: return null
    return values.map { value ->
      (value as? String)?.trim() ?: return null
    }
  }

  /** JSON-serializes the validated config for the intent extra. */
  private fun configJson(config: NormalizedTunnelConfig): String {
    val json = JSONObject()
    json.put("nodeId", config.nodeId)
    json.put("serverIp", config.serverIp)
    json.put("serverPort", config.serverPort)
    json.put("protocol", config.protocol)
    json.put("configText", config.configText)
    json.put("dnsServers", JSONArray(config.dnsServers))
    json.put("enableKillSwitch", config.enableKillSwitch)
    json.put("disallowedApps", JSONArray(config.disallowedApps))
    return json.toString()
  }
}

/** At most [limit] bytes: a bigger file is refused by SealedExport.inspect as damaged, never read whole. */
private fun readAtMost(input: InputStream, limit: Int): ByteArray {
  val out = java.io.ByteArrayOutputStream()
  val buffer = ByteArray(8192)
  while (out.size() < limit) {
    val read = input.read(buffer, 0, minOf(buffer.size, limit - out.size()))
    if (read < 0) break
    out.write(buffer, 0, read)
  }
  return out.toByteArray()
}

/** The picker's suggested name: letters, digits, spaces, dots, dashes and underscores only. */
private fun safeFileName(name: String): String =
  name.filter { it.isLetterOrDigit() || it in " .-_" }.trim().take(80).ifEmpty { "TunnelWall settings.tunnelwall" }
