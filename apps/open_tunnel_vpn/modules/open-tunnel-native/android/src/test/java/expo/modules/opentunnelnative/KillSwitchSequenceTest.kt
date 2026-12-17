package expo.modules.opentunnelnative

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Every sequence of up to six service events, with the kill switch on or off at each one, checked against the rules in
 * AGENTS.md: the block arms only once a tunnel connected with the switch on, a drop or failed start never lifts it, and
 * only Disconnect / Stop blocking (USER_STOP) or a revoke lifts it.
 */
class KillSwitchSequenceTest {

  private val events = KillSwitchEvent.values().toList()
  private val lifts = setOf(KillSwitchEvent.USER_STOP, KillSwitchEvent.ENGINE_REVOKED, KillSwitchEvent.BLOCK_REVOKED)

  private data class Step(val event: KillSwitchEvent, val enabled: Boolean)

  private fun sequences(length: Int): Sequence<List<Step>> =
    if (length == 0) sequenceOf(emptyList())
    else sequences(length - 1).flatMap { prefix -> events.asSequence().flatMap { e -> sequenceOf(prefix + Step(e, true), prefix + Step(e, false)) } }

  private fun forEverySequence(check: (List<Step>, List<Boolean>) -> Unit) {
    for (length in 1..6) {
      for (steps in sequences(length)) {
        var armed = false
        val trace = steps.map { step -> KillSwitch.next(armed, step.enabled, step.event).also { armed = it } }
        check(steps, trace)
      }
    }
  }

  @Test
  fun armedOnlyAfterAConnectWithTheSwitchOnAndNoLiftSince() {
    forEverySequence { steps, trace ->
      for (i in steps.indices) {
        if (!trace[i]) continue
        val lastLift = steps.subList(0, i + 1).indexOfLast { it.event in lifts }
        val connectedSince = steps.subList(lastLift + 1, i + 1).any { it.event == KillSwitchEvent.CONNECTED && it.enabled }
        assertTrue("armed without a connect since the last lift: $steps", connectedSince)
      }
    }
  }

  @Test
  fun aDropOrAFailedStartNeverLiftsTheBlock() {
    forEverySequence { steps, trace ->
      for (i in steps.indices) {
        if (steps[i].event == KillSwitchEvent.ENGINE_ENDED) {
          assertEquals("engine end changed the block: $steps", if (i == 0) false else trace[i - 1], trace[i])
        }
      }
    }
  }

  @Test
  fun onlyAStopOrARevokeOrTheSwitchTurnedOffLiftsAnArmedBlock() {
    forEverySequence { steps, trace ->
      for (i in 1 until steps.size) {
        if (!trace[i - 1] || trace[i]) continue
        val step = steps[i]
        val allowed = step.event in lifts || (!step.enabled && (step.event == KillSwitchEvent.START || step.event == KillSwitchEvent.CONNECTED))
        assertTrue("block lifted by $step in $steps", allowed)
      }
    }
  }

  @Test
  fun aLiftAlwaysEndsArmedWhateverTheSwitchSays() {
    forEverySequence { steps, trace ->
      steps.forEachIndexed { i, step -> if (step.event in lifts) assertFalse("$steps", trace[i]) }
    }
  }

  // The service holds its block only while armed and no engine interface is up; a relay switch (connecting) and a dead
  // engine (disconnected, error) keep it, a connected or reasserting engine owns the routes.
  @Test
  fun aRelaySwitchAfterADropKeepsTheBlockUntilTheNextRelayConnects() {
    var armed = KillSwitch.next(false, true, KillSwitchEvent.START)
    assertFalse(KillSwitch.holdsBlock(armed, TunnelStatus.CONNECTING))
    armed = KillSwitch.next(armed, true, KillSwitchEvent.CONNECTED)
    assertFalse(KillSwitch.holdsBlock(armed, TunnelStatus.CONNECTED))
    armed = KillSwitch.next(armed, true, KillSwitchEvent.ENGINE_ENDED)
    assertTrue(KillSwitch.holdsBlock(armed, TunnelStatus.ERROR))
    armed = KillSwitch.next(armed, true, KillSwitchEvent.START)
    assertTrue(KillSwitch.holdsBlock(armed, TunnelStatus.CONNECTING))
    armed = KillSwitch.next(armed, true, KillSwitchEvent.ENGINE_ENDED)
    assertTrue(KillSwitch.holdsBlock(armed, TunnelStatus.DISCONNECTED))
    armed = KillSwitch.next(armed, true, KillSwitchEvent.CONNECTED)
    assertFalse(KillSwitch.holdsBlock(armed, TunnelStatus.CONNECTED))
    assertFalse(KillSwitch.holdsBlock(armed, TunnelStatus.REASSERTING))
    armed = KillSwitch.next(armed, true, KillSwitchEvent.USER_STOP)
    for (status in TunnelStatus.ALL) assertFalse(status, KillSwitch.holdsBlock(armed, status))
  }

  @Test
  fun theNotificationOffersStopBlockingAndTheTileNeverLiftsTheBlock() {
    assertEquals("Stop blocking", TunnelNotice.action(blocking = true).label)
    assertEquals(ServiceContracts.ACTION_STOP, TunnelNotice.action(blocking = true).serviceAction)
    assertTrue(TunnelNotice.action(blocking = true).authenticationRequired)
    for (status in TunnelStatus.ALL) {
      if (TunnelTile.look(status, blocking = true) == TunnelTile.Look.BLOCKING) {
        assertEquals(status, TunnelTile.Tap.OPEN_APP, TunnelTile.tap(status, blocking = true))
      }
    }
  }
}
