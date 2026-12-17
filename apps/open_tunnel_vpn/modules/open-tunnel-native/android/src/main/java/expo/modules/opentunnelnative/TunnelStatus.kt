package expo.modules.opentunnelnative

// Pure (no Android imports), so the JVM harness can compile what reads it (TunnelTile, KillSwitch).

/**
 * Status names shared with the TS contract (`VpnStatusState`, plan §4.1).
 * Keeping the strings in one place makes the Kotlin writer and the JS
 * reader structurally comparable.
 */
object TunnelStatus {
  const val DISCONNECTED = "disconnected"
  const val CONNECTING = "connecting"
  const val CONNECTED = "connected"
  const val DISCONNECTING = "disconnecting"
  const val REASSERTING = "reasserting"
  const val ERROR = "error"

  val ALL: Set<String> =
    setOf(DISCONNECTED, CONNECTING, CONNECTED, DISCONNECTING, REASSERTING, ERROR)

  fun requireKnown(state: String) {
    require(state in ALL) { "unknown tunnel status $state" }
  }
}
