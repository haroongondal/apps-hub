package expo.modules.opentunnelnative

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Test

class TunnelNoticeTest {
  @Test fun whileTheTunnelRunsTheButtonDisconnectsThroughTheServiceStop() {
    assertEquals(TunnelNotice.Action("Disconnect", ServiceContracts.ACTION_STOP), TunnelNotice.action(blocking = false))
    assertEquals("VPN tunnel service running", TunnelNotice.text(blocking = false))
  }

  @Test fun whileBlockingTheButtonStopsBlockingThroughTheSameStop() {
    // ACTION_STOP runs stopTunnel: USER_STOP disarms the kill switch (KillSwitchTest) and releases the block, as the app's Stop blocking does.
    assertEquals(TunnelNotice.Action("Stop blocking", ServiceContracts.ACTION_STOP), TunnelNotice.action(blocking = true))
    assertEquals(TunnelNotice.TEXT_BLOCKING, TunnelNotice.text(blocking = true))
  }

  @Test fun bothButtonsNeedTheUnlockedPhone() {
    assertEquals(true, TunnelNotice.action(blocking = false).authenticationRequired)
    assertEquals(true, TunnelNotice.action(blocking = true).authenticationRequired)
  }

  @Test fun neverAConnectOrAnyOtherServiceAction() {
    for (blocking in listOf(true, false)) {
      val a = TunnelNotice.action(blocking)
      assertEquals(ServiceContracts.ACTION_STOP, a.serviceAction)
      assertNotEquals(ServiceContracts.ACTION_START, a.serviceAction)
      assertNotEquals(ServiceContracts.ACTION_RELEASE, a.serviceAction)
    }
  }
}
