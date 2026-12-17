package com.opentunnel.open_tunnel_vpn.engines

import android.content.Context
import android.content.Intent
import android.net.VpnService
import com.wireguard.android.backend.GoBackend
import com.wireguard.android.backend.Tunnel
import com.wireguard.config.Config
import expo.modules.opentunnelnative.KillSwitch
import expo.modules.opentunnelnative.ServiceContracts
import expo.modules.opentunnelnative.TunnelEventBus
import expo.modules.opentunnelnative.TunnelStateRegistry
import expo.modules.opentunnelnative.TunnelStatus
import expo.modules.opentunnelnative.TrafficTicker
import java.io.BufferedReader
import java.io.StringReader

/**
 * WireGuard engine over the non-root GoBackend of `com.wireguard.android:tunnel`
 * (pinned 1.0.20260102, Apache-2.0).
 *
 * Artifact-verified integration (docs/phase2-session-log.md): GoBackend
 * hosts its own VpnService — `GoBackend$VpnService`, declared by the
 * library manifest and started internally via `context.startService` after
 * `VpnService.prepare` — so this app service is NOT the tun owner on this
 * path. The app service remains the foreground/controller host, and the
 * session itself lives in the library service. `WgQuickBackend` is the
 * root-only backend and is never touched here.
 *
 * Traffic comes from real `GoBackend.getStatistics` byte totals.
 *
 * Kill switch: with library-owned hosting there is no app-side Builder in
 * this engine, so, as with OpenVPN, OpenTunnelVpnService holds the block. A
 * tunnel that was up and goes down by itself (GoBackend's own VpnService
 * ended) sends the service a RELEASE (KillSwitch.onWireGuardDown), which
 * raises the block while the switch is armed; a stop the service asked for
 * sends none. The VpnService bypass opt-out is never called anywhere in this
 * codebase (grep gate in the phase acceptance list).
 */
class WireGuardEngine(context: Context) : TunnelEngine {

  override val hostsThroughAppService = false

  override val session = ServiceContracts.nextEngineSession()

  private val appContext = context.applicationContext
  private val tunnel = ActiveTunnel("TunnelWall")
  private var backend: GoBackend? = null
  // Set before a stop the service asked for, so the DOWN it causes is not taken for a drop.
  @Volatile private var stopping = false
  // Set when the tunnel came up; a DOWN before that is start() failing, which the service already handles.
  @Volatile private var wasUp = false

  override fun start(config: EngineConfig): EngineStart {
    val engineBackend = engine()

    // Payload first class; UI-provided excluded apps ride the parsed
    // [Interface] section via the published ExcludedApplications attribute
    // (Interface exposes getExcludedApplications in this artifact).
    val merged = mergeDisallowedApps(config.configText, config.disallowedApps)
    val parsed = Config.parse(BufferedReader(StringReader(merged)))

    val resultingState = engineBackend.setState(tunnel, Tunnel.State.UP, parsed)
    if (resultingState == Tunnel.State.DOWN) {
      throw IllegalStateException("wireguard backend stayed DOWN after setState")
    }
    // The session is up in the library service; the `connected` status
    // arrives through ActiveTunnel.onStateChange (single authority).
    return EngineStart(connected = true)
  }

  override fun stop() {
    stopping = true
    val engineBackend = backend ?: return
    // Best effort DOWN; ActiveTunnel.onStateChange reports the resulting
    // disconnect through the registry, and stopTunnel() converges the state
    // even if this call throws mid-teardown.
    runCatching { engineBackend.setState(tunnel, Tunnel.State.DOWN, null) }
  }

  override fun trafficCounters(): Pair<Long, Long>? {
    val engineBackend = backend ?: return null
    if (!tunnelActive) return null
    val statistics = engineBackend.getStatistics(tunnel)
    return statistics.totalRx() to statistics.totalTx()
  }

  private val tunnelActive: Boolean
    get() = backend?.getState(tunnel) == Tunnel.State.UP

  /** Single GoBackend instance per process; the constructor loads the
   * bundled wireguard-go shared library (libwg-go.so in the AAR). */
  private fun engine(): GoBackend {
    var current = backend
    if (current == null) {
      synchronized(this) {
        current = backend ?: GoBackend(appContext).also { backend = it }
      }
    }
    return current!!
  }

  // Another VPN app, or Disconnect in the system settings, takes the slot away: this app then needs consent again. A failed check
  // counts as still allowed, so the service tries the block (Android refuses it if the consent is really gone).
  private fun consentLost(): Boolean = runCatching { VpnService.prepare(appContext) != null }.getOrDefault(false)

  private fun release(ended: KillSwitch.EngineRelease) {
    runCatching {
      appContext.startService(
        Intent()
          .setClassName(appContext, ServiceContracts.SERVICE_CLASS_NAME)
          .setAction(ServiceContracts.ACTION_RELEASE)
          .putExtra(ServiceContracts.EXTRA_HOLD, ended.hold)
          .putExtra(ServiceContracts.EXTRA_REVOKED, ended.revoked)
          .putExtra(ServiceContracts.EXTRA_ENGINE, session),
      )
    }
  }

  private fun mergeDisallowedApps(configText: String, disallowedApps: List<String>): String {
    if (disallowedApps.isEmpty()) return configText
    val lines = configText.lineSequence().toMutableList()
    val interfaceAt = lines.indexOfFirst { it.trim().equals("[Interface]", ignoreCase = true) }
    require(interfaceAt >= 0) { "wireguard payload has no [Interface] section" }
    val packages = disallowedApps.joinToString(", ") { appId -> appId.trim() }
    lines.add(interfaceAt + 1, "ExcludedApplications = $packages")
    return lines.joinToString("\n")
  }

  /** One tunnel per engine instance, named for the single active node;
   * state callbacks update the shared registry and the traffic cadence. */
  private inner class ActiveTunnel(private val tunnelName: String) : Tunnel {
    override fun getName(): String = tunnelName

    override fun onStateChange(state: Tunnel.State) {
      when (state) {
        Tunnel.State.UP -> reportConnected()
        Tunnel.State.DOWN -> reportDisconnected()
        Tunnel.State.TOGGLE -> {
          // The engine only ever requests UP and DOWN; if TOGGLE still
          // arrives, mirror the backend's real state instead of guessing.
          if (tunnelActive) reportConnected() else reportDisconnected()
        }
      }
    }

    private fun reportConnected() {
      wasUp = true
      TunnelStateRegistry.setStatus(TunnelStatus.CONNECTED)
      TunnelEventBus.postStatus(TunnelStatus.CONNECTED, null)
      TrafficTicker.start {
        trafficCounters()
          ?: throw IllegalStateException(
            "engine counters unavailable (not active) — ticker falls back to TrafficStats",
          )
      }
    }

    private fun reportDisconnected() {
      TrafficTicker.stop()
      TunnelStateRegistry.setStatus(TunnelStatus.DISCONNECTED)
      TunnelEventBus.postStatus(TunnelStatus.DISCONNECTED, null)
      val ended = KillSwitch.onWireGuardDown(wasUp, stopping, consentLost())
      wasUp = false
      if (ended != null) release(ended)
    }
  }
}
