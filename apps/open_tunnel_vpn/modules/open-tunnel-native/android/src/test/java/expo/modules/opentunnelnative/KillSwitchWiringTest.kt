package expo.modules.opentunnelnative

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** OpenTunnelVpnService (app code, needs Android) hands every engine status to KillSwitch.onEngineStatus and does only what it says. */
class KillSwitchWiringTest {
  private val service = File("../../../android/app/src/main/java/com/opentunnel/open_tunnel_vpn/OpenTunnelVpnService.kt").readText()
  private val engine = Any()

  @Test fun theListenerReadsThePostersEngineThenAsksTheDecisionOnTheMainThread() {
    val body = service.substringAfter("override fun onStatus(").substringBefore("override fun onTraffic")
    val code = body.lines().map { it.trim() }.filter { it.isNotEmpty() && !it.startsWith("//") }
    assertEquals(
      listOf(
        "state: String, message: String?, code: String?) {",
        "val postedBy = engine",
        "main.post {",
        "val step = KillSwitch.onEngineStatus(armed, killSwitchEnabled, postedBy, engine, state) ?: return@post",
        "setArmed(step.armed)",
        "if (step.release) releaseBlock()",
        "}",
        "}",
      ),
      code,
    )
    // No other path arms the switch on CONNECTED.
    assertFalse(service.contains("KillSwitchEvent.CONNECTED"))
  }

  @Test fun aStopRunTakesTheEngineOnlyWhileNoStartClaimedTheTunnelSince() {
    val run = service.substringAfter("stopExecutor.execute {").substringBefore("runCatching { active?.stop() }")
    val code = run.lines().map { it.trim() }.filter { it.isNotEmpty() && !it.startsWith("//") }
    assertEquals(
      listOf(
        "var converged = false",
        "try {",
        "val active = synchronized(stateLock) {",
        "if (ServiceContracts.stopRunOwnsEngine(startGeneration.get(), requestGeneration)) engine.also { engine = null } else null",
        "}",
      ),
      code,
    )
    assertTrue(ServiceContracts.stopRunOwnsEngine(4, 4))
    assertFalse(ServiceContracts.stopRunOwnsEngine(5, 4))
  }

  @Test fun aReleaseAsksTheDecisionThenStopsTheEngineAndHoldsTheBlockWhileArmed() {
    val body = service.substringAfter("ServiceContracts.ACTION_RELEASE -> {").substringBefore("setServerActive(false)")
    val code = body.lines().map { it.trim() }.filter { it.isNotEmpty() && !it.startsWith("//") }
    assertEquals(
      listOf(
        "val current = engine?.let { (it as? OpenVpnEngine)?.session ?: 0L }",
        "val revoked = intent?.getBooleanExtra(ServiceContracts.EXTRA_REVOKED, false) == true",
        "val sender = intent?.getLongExtra(ServiceContracts.EXTRA_ENGINE, 0L) ?: 0L",
        "val nextArmed = KillSwitch.onRelease(armed, killSwitchEnabled, current, sender, revoked)",
        "if (nextArmed == null) {",
        "Log.i(TAG, \"ignored a release from a replaced engine\")",
        "return START_NOT_STICKY",
        "}",
        "engine?.let { runCatching { it.stop() } }",
        "engine = null",
        "TrafficTicker.stop()",
        "setArmed(nextArmed)",
        "if (armed && holdBlock()) return START_NOT_STICKY",
      ),
      code,
    )
    // Stale: another engine runs. Not stale: the sender itself, or no engine at all.
    assertNull(KillSwitch.onRelease(armed = true, enabled = true, currentSession = 5, sender = 4, revoked = false))
    assertEquals(true, KillSwitch.onRelease(armed = true, enabled = true, currentSession = 4, sender = 4, revoked = false))
    assertEquals(true, KillSwitch.onRelease(armed = true, enabled = true, currentSession = null, sender = 4, revoked = false))
    assertEquals(false, KillSwitch.onRelease(armed = true, enabled = true, currentSession = 4, sender = 4, revoked = true))
    assertEquals(false, KillSwitch.onRelease(armed = false, enabled = true, currentSession = 4, sender = 4, revoked = false))
  }

  @Test fun aStatusPostedWhileTheServiceHadNoEngineNeverTouchesTheSwitch() {
    for (state in TunnelStatus.ALL) {
      assertNull(KillSwitch.onEngineStatus(armed = false, enabled = true, postedBy = null, current = null, state = state))
      assertNull(KillSwitch.onEngineStatus(armed = true, enabled = true, postedBy = null, current = null, state = state))
      assertNull(KillSwitch.onEngineStatus(armed = true, enabled = true, postedBy = null, current = engine, state = state))
      assertNull(KillSwitch.onEngineStatus(armed = true, enabled = true, postedBy = Any(), current = engine, state = state))
    }
  }

  @Test fun theCurrentEnginesConnectedArmsWithTheSwitchOnAndLiftsTheBlock() {
    assertEquals(KillSwitch.StatusStep(armed = true, release = true), KillSwitch.onEngineStatus(false, true, engine, engine, TunnelStatus.CONNECTED))
    assertEquals(KillSwitch.StatusStep(armed = false, release = true), KillSwitch.onEngineStatus(false, false, engine, engine, TunnelStatus.CONNECTED))
    assertEquals(KillSwitch.StatusStep(armed = true, release = false), KillSwitch.onEngineStatus(true, true, engine, engine, TunnelStatus.ERROR))
    assertTrue(KillSwitch.onEngineStatus(true, true, engine, engine, TunnelStatus.REASSERTING)!!.release)
  }
}
