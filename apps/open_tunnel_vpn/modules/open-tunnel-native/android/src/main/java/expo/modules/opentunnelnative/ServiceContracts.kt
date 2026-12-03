package expo.modules.opentunnelnative

import java.util.concurrent.atomic.AtomicLong

/**
 * Addressing for the app-package traffic service the module starts. The
 * module cannot import app classes (the Gradle dependency points the other
 * way), so the component is addressed by string; the action names and the
 * extras key live here as the single shared contract, imported by the
 * app-side service (one-way app → module dependency).
 */
object ServiceContracts {
  const val SERVICE_CLASS_NAME = "com.opentunnel.open_tunnel_vpn.OpenTunnelVpnService"
  const val ACTION_START = "expo.modules.opentunnelnative.action.START_TUNNEL"
  const val ACTION_STOP = "expo.modules.opentunnelnative.action.STOP_TUNNEL"
  const val ACTION_RELEASE = "expo.modules.opentunnelnative.action.RELEASE_TUNNEL"
  const val EXTRA_CONFIG = "config"
  const val EXTRA_HOLD = "hold"
  const val EXTRA_REVOKED = "revoked"
  const val EXTRA_ENGINE = "engine"

  private val engineSessions = AtomicLong(0)

  /** Every engine takes the next session (from 1) when it is made and names it in its RELEASE, whichever engine it is. */
  fun nextEngineSession(): Long = engineSessions.incrementAndGet()

  // A relay switch replaces the engine before the old one's RELEASE may arrive; that RELEASE must not end the new one.
  fun isStaleRelease(currentEngine: Long?, sender: Long): Boolean = currentEngine != null && currentEngine != sender

  // A Disconnect's stop run may wait behind an earlier one; once a start has claimed the tunnel since, that start stopped the
  // engine the run was for and the service's engine is the new one, which the run must not stop.
  fun stopRunOwnsEngine(startGeneration: Long, requestGeneration: Long): Boolean = startGeneration == requestGeneration
}
