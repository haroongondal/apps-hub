package com.opentunnel.open_tunnel_vpn

import android.app.PendingIntent
import android.content.Intent
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.service.quicksettings.Tile
import android.service.quicksettings.TileService
import android.util.Log
import expo.modules.opentunnelnative.TunnelEventBus
import expo.modules.opentunnelnative.TunnelStateRegistry
import expo.modules.opentunnelnative.TunnelTile

/**
 * Quick Settings tile: shows Connected, Internet blocked or Off from TunnelStateRegistry (TunnelTile decides).
 * A tap while a tunnel is up sends OpenTunnelVpnService its own ACTION_STOP, the stopTunnel the app's Disconnect
 * button and the notification reach, so the kill switch is disarmed exactly as there; any other tap opens the app.
 * No Connect and no Stop blocking from here. On a locked phone both wait for the unlock (unlockAndRun), and the
 * tap is decided again afterwards. Exported only to the system, behind BIND_QUICK_SETTINGS_TILE.
 */
class TunnelTileService : TileService() {

  private val main = Handler(Looper.getMainLooper())

  // Registered only while the tile is visible, so an open panel follows the tunnel without the app.
  private val listener = object : TunnelEventBus.Listener {
    override fun onStatus(state: String, message: String?, code: String?) {
      main.post { refresh() }
    }

    override fun onTraffic(bytesIn: Long, bytesOut: Long, connectedDurationSec: Long) = Unit

    override fun onKillSwitch(blocking: Boolean) {
      main.post { refresh() }
    }
  }

  override fun onStartListening() {
    super.onStartListening()
    TunnelEventBus.add(listener)
    refresh()
  }

  override fun onStopListening() {
    TunnelEventBus.remove(listener)
    super.onStopListening()
  }

  override fun onClick() {
    super.onClick()
    if (isLocked) unlockAndRun { act() } else act()
  }

  private fun act() {
    when (TunnelTile.tap(TunnelStateRegistry.statusState, TunnelStateRegistry.blocking)) {
      TunnelTile.Tap.DISCONNECT -> disconnect()
      TunnelTile.Tap.OPEN_APP -> openApp()
    }
  }

  /** The VPN service is already in the foreground while a tunnel is up, so a plain start reaches its onStartCommand. */
  private fun disconnect() {
    val stop = Intent(this, OpenTunnelVpnService::class.java).setAction(TunnelTile.DISCONNECT_ACTION)
    runCatching { startService(stop) }
      .onSuccess { refresh() }
      .onFailure {
        // The app's own Disconnect button is the fallback; nothing is retried here.
        Log.w(TAG, "could not reach the VPN service: ${it.javaClass.simpleName}")
        openApp()
      }
  }

  private fun openApp() {
    val intent = Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    runCatching {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
        startActivityAndCollapse(PendingIntent.getActivity(this, TunnelTile.REQUEST_CODE, intent, PendingIntent.FLAG_IMMUTABLE))
      } else {
        @Suppress("DEPRECATION")
        startActivityAndCollapse(intent)
      }
    }.onFailure { Log.w(TAG, "could not open the app: ${it.javaClass.simpleName}") }
  }

  private fun refresh() {
    val tile = qsTile ?: return
    val view = TunnelTile.view(TunnelStateRegistry.statusState, TunnelStateRegistry.blocking)
    tile.label = TunnelTile.LABEL
    tile.state = if (view.active) Tile.STATE_ACTIVE else Tile.STATE_INACTIVE
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) tile.subtitle = view.subtitle
    tile.contentDescription = "${TunnelTile.LABEL}, ${view.subtitle}"
    tile.updateTile()
  }

  companion object {
    private const val TAG = "TunnelTileService"
  }
}
