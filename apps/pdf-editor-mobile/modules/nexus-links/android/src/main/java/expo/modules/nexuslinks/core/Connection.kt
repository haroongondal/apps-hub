package expo.modules.nexuslinks.core

/** One network the phone is connected to. */
data class Net(val internet: Boolean, val vpn: Boolean)

object Connection {
  // A VPN can stay up with nothing under it (TunnelWall's kill switch in airplane mode), so alone it is no connection.
  fun online(networks: List<Net>): Boolean = networks.any { it.internet && !it.vpn }

  /** Null when the phone's networks could not be read: that is neither online nor offline, and `failed` gets the reason. */
  fun check(failed: (Exception) -> Unit, networks: () -> List<Net>): Boolean? = try {
    online(networks())
  } catch (e: Exception) {
    failed(e)
    null
  }
}
