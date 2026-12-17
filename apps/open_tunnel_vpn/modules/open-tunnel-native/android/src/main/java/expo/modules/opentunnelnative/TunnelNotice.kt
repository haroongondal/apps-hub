package expo.modules.opentunnelnative

// Pure (no Android imports) so the JVM harness can run TunnelNoticeTest.

/**
 * The VPN notification's text and its one button. Both labels send the service its own ACTION_STOP, which runs
 * stopTunnel: the kill switch is disarmed (KillSwitchEvent.USER_STOP), the block is released and the engine stops.
 * That is the same path as the app's Disconnect and Stop blocking buttons (client.stopTunnel). There is no Connect:
 * relay ranking lives in the app's JS.
 */
object TunnelNotice {
  const val TEXT_RUNNING = "VPN tunnel service running"
  const val TEXT_BLOCKING = "Internet is blocked until the VPN reconnects. Open TunnelWall to connect or stop blocking."
  const val REQUEST_CODE = 2

  /** [authenticationRequired]: the phone must be unlocked first (Android 12+), so nobody can drop the VPN from the lock screen. */
  data class Action(val label: String, val serviceAction: String, val authenticationRequired: Boolean = true)

  fun text(blocking: Boolean): String = if (blocking) TEXT_BLOCKING else TEXT_RUNNING

  /** "Stop blocking" while the kill switch holds the block, otherwise "Disconnect". */
  fun action(blocking: Boolean): Action =
    Action(if (blocking) "Stop blocking" else "Disconnect", ServiceContracts.ACTION_STOP)
}
