package expo.modules.opentunnelnative

enum class KillSwitchEvent { START, CONNECTED, ENGINE_ENDED, ENGINE_REVOKED, USER_STOP, BLOCK_REVOKED }

object KillSwitch {
  // Armed only after a tunnel reached connected, so a dead relay on a first connect never blocks the internet.
  fun next(armed: Boolean, enabled: Boolean, event: KillSwitchEvent): Boolean =
    when (event) {
      KillSwitchEvent.START -> armed && enabled
      KillSwitchEvent.CONNECTED -> enabled
      KillSwitchEvent.ENGINE_ENDED -> armed
      KillSwitchEvent.ENGINE_REVOKED, KillSwitchEvent.USER_STOP, KillSwitchEvent.BLOCK_REVOKED -> false
    }

  // A status the engine posted before a relay switch reaches the main thread after the new engine started: it speaks for an engine that
  // is gone, so it must neither arm the switch nor lift the block held while the new engine connects. A status posted while the
  // service had no engine (its own connecting, error and disconnected posts, or an engine still posting after Disconnect cleared it)
  // speaks for no engine at all: a late CONNECTED would otherwise re-arm the switch the owner just turned off.
  fun fromCurrentEngine(postedBy: Any?, current: Any?): Boolean = postedBy != null && postedBy === current

  /** What an engine status does to the switch: the new armed state, and whether the block is lifted. Null: not the current engine's. */
  data class StatusStep(val armed: Boolean, val release: Boolean)

  // OpenTunnelVpnService's status listener calls this on the main thread with the engine it read when the status was posted.
  fun onEngineStatus(armed: Boolean, enabled: Boolean, postedBy: Any?, current: Any?, state: String): StatusStep? {
    if (!fromCurrentEngine(postedBy, current)) return null
    val next = if (state == TunnelStatus.CONNECTED) next(armed, enabled, KillSwitchEvent.CONNECTED) else armed
    return StatusStep(next, !holdsBlock(next, state))
  }

  // OpenTunnelVpnService's RELEASE handler calls this with the session of the engine it runs (null for none) and the sender's.
  // Null: the RELEASE comes from an engine a relay switch already replaced, and changes nothing. Else the new armed state; the
  // service then stops the engine and holds the block while armed.
  fun onRelease(armed: Boolean, enabled: Boolean, currentSession: Long?, sender: Long, revoked: Boolean): Boolean? {
    if (ServiceContracts.isStaleRelease(currentSession, sender)) return null
    return next(armed, enabled, if (revoked) KillSwitchEvent.ENGINE_REVOKED else KillSwitchEvent.ENGINE_ENDED)
  }

  /** What an engine whose tunnel ended by itself sends the service as its RELEASE. */
  data class EngineRelease(val hold: Boolean, val revoked: Boolean)

  // WireGuard's GoBackend reports DOWN both for a stop() the service asked for and when its own VpnService ends (another VPN or
  // the system settings took the slot, or the system stopped it). A tunnel that was up and went down by itself sends RELEASE as
  // ics-openvpn's NOTCONNECTED does, so the service holds the block while armed, or ends when the consent was taken (revoked).
  // A requested stop, or a DOWN before the tunnel ever came up (start() then fails on its own), sends nothing.
  fun onWireGuardDown(wasUp: Boolean, stopping: Boolean, consentLost: Boolean): EngineRelease? =
    if (wasUp && !stopping) EngineRelease(hold = false, revoked = consentLost) else null

  // ics-openvpn keeps its interface while reasserting (tun reopen is NOACTION or OPEN_BEFORE_CLOSE); a block would replace it.
  fun holdsBlock(armed: Boolean, status: String): Boolean =
    armed && status != TunnelStatus.CONNECTED && status != TunnelStatus.REASSERTING

  // Android resets an app's interface when the same app establishes another, so an engine started after the block may have replaced it.
  fun reusesBlock(held: Boolean, engineStartedSince: Boolean): Boolean = held && !engineStartedSince

  /** What a block attempt left behind; [closeOld] and [publish] are what OpenTunnelVpnService.holdBlock does next. */
  data class BlockOutcome(val held: Boolean, val closeOld: Boolean, val publish: Boolean?)

  // Known edge, pinned by KillSwitchTest: a failed establish() still closes the old block. holdBlock only gets here when no live block can be
  // reused, i.e. an engine started since (Android then replaced the block, so the old fd is dead) or there was none. If that engine failed before
  // its own establish, the old interface was still alive and this closes it. Keeping it would instead claim a block that an established engine
  // already replaced, so the honest report was kept: not blocking. failStart, RELEASE and the implicit start then tear the service down; startTunnel ignores the result and goes on to start the engine.
  fun afterEstablish(hadBlock: Boolean, established: Boolean): BlockOutcome =
    BlockOutcome(held = established, closeOld = true, publish = if (established) true else if (hadBlock) false else null)
}
