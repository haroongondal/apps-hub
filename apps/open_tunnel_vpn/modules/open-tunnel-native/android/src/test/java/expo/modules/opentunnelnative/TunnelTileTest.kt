package expo.modules.opentunnelnative

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class TunnelTileTest {
  @Test fun aTunnelThatIsUpShowsConnectedAndATapDisconnects() {
    for (status in listOf(TunnelStatus.CONNECTED, TunnelStatus.REASSERTING)) {
      assertEquals(TunnelTile.View(TunnelTile.Look.CONNECTED, true, "Connected"), TunnelTile.view(status, blocking = false))
      assertEquals(TunnelTile.Tap.DISCONNECT, TunnelTile.tap(status, blocking = false))
    }
  }

  @Test fun theHeldBlockShowsBlockingAndATapOnlyOpensTheApp() {
    for (status in listOf(TunnelStatus.DISCONNECTED, TunnelStatus.CONNECTING, TunnelStatus.ERROR)) {
      assertEquals(TunnelTile.View(TunnelTile.Look.BLOCKING, true, "Internet blocked"), TunnelTile.view(status, blocking = true))
      // Stop blocking lifts the kill switch: never from the tile, only from the app or the notification.
      assertEquals(TunnelTile.Tap.OPEN_APP, TunnelTile.tap(status, blocking = true))
    }
  }

  @Test fun nothingUpShowsOffAndATapOpensTheAppNeverConnects() {
    assertEquals(TunnelTile.View(TunnelTile.Look.OFF, false, "Off"), TunnelTile.view(TunnelStatus.DISCONNECTED, blocking = false))
    assertEquals(TunnelTile.View(TunnelTile.Look.OFF, false, "Off"), TunnelTile.view(TunnelStatus.ERROR, blocking = false))
    assertEquals("Connecting", TunnelTile.view(TunnelStatus.CONNECTING, blocking = false).subtitle)
    assertEquals("Disconnecting", TunnelTile.view(TunnelStatus.DISCONNECTING, blocking = false).subtitle)
    for (status in listOf(TunnelStatus.DISCONNECTED, TunnelStatus.CONNECTING, TunnelStatus.DISCONNECTING, TunnelStatus.ERROR)) {
      assertFalse(TunnelTile.view(status, blocking = false).active)
      assertEquals(TunnelTile.Tap.OPEN_APP, TunnelTile.tap(status, blocking = false))
    }
  }

  @Test fun everyStatusHasALookAndOnlyAnUpTunnelDisconnects() {
    for (status in TunnelStatus.ALL) {
      for (blocking in listOf(true, false)) {
        val tap = TunnelTile.tap(status, blocking)
        val up = status == TunnelStatus.CONNECTED || status == TunnelStatus.REASSERTING
        assertEquals(if (up) TunnelTile.Tap.DISCONNECT else TunnelTile.Tap.OPEN_APP, tap)
        assertTrue(TunnelTile.view(status, blocking).subtitle.isNotEmpty())
      }
    }
  }

  @Test fun disconnectIsTheServiceStopTheAppAndTheNotificationUse() {
    assertEquals(ServiceContracts.ACTION_STOP, TunnelTile.DISCONNECT_ACTION)
    assertEquals(TunnelNotice.action(blocking = false).serviceAction, TunnelTile.DISCONNECT_ACTION)
  }

  @Test fun theTileRequestCodeDiffersFromTheNotificationButtons() {
    assertTrue(TunnelTile.REQUEST_CODE != TunnelNotice.REQUEST_CODE)
  }
}
