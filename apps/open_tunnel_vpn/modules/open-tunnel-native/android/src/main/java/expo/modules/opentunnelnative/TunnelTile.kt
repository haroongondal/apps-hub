package expo.modules.opentunnelnative

// Pure (no Android imports) so the JVM harness can run TunnelTileTest.

/**
 * The Quick Settings tile: what it shows and what a tap does, from the status and the kill-switch block that
 * TunnelStateRegistry holds in the app process. A dead process reads as off, which is true: the tunnel and the
 * block live in that process.
 *
 * A tap disconnects only while a tunnel is up (connected or reasserting), through the service's own ACTION_STOP,
 * the same stopTunnel the app's Disconnect button and the notification reach. Every other tap opens the app:
 * there is no Connect (relay ranking lives in the app's JS) and no Stop blocking from the tile, so the kill
 * switch is lifted only from the app or the notification.
 */
object TunnelTile {
  const val LABEL = "TunnelWall"
  const val REQUEST_CODE = 3

  enum class Look { CONNECTED, BLOCKING, OFF }

  enum class Tap { DISCONNECT, OPEN_APP }

  /** [active]: Tile.STATE_ACTIVE (protected: a tunnel is up or traffic is blocked) instead of STATE_INACTIVE. */
  data class View(val look: Look, val active: Boolean, val subtitle: String)

  fun look(status: String, blocking: Boolean): Look =
    when {
      status == TunnelStatus.CONNECTED || status == TunnelStatus.REASSERTING -> Look.CONNECTED
      blocking -> Look.BLOCKING
      else -> Look.OFF
    }

  fun view(status: String, blocking: Boolean): View =
    when (look(status, blocking)) {
      Look.CONNECTED -> View(Look.CONNECTED, true, "Connected")
      Look.BLOCKING -> View(Look.BLOCKING, true, "Internet blocked")
      Look.OFF ->
        View(
          Look.OFF,
          false,
          when (status) {
            TunnelStatus.CONNECTING -> "Connecting"
            TunnelStatus.DISCONNECTING -> "Disconnecting"
            else -> "Off"
          },
        )
    }

  /** Decided again after the unlock, so a tunnel that dropped meanwhile opens the app instead of lifting a block. */
  fun tap(status: String, blocking: Boolean): Tap =
    if (look(status, blocking) == Look.CONNECTED) Tap.DISCONNECT else Tap.OPEN_APP

  /** The service action a Disconnect tap sends: the existing stop, never a start or a release. */
  const val DISCONNECT_ACTION = ServiceContracts.ACTION_STOP
}
