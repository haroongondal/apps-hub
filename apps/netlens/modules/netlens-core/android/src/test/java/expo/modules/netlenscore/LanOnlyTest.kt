package expo.modules.netlenscore

import java.net.InetAddress
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** A sweep of anything but the Wi-Fi itself saves devices that do not exist. */
class LanOnlyTest {

  @Test
  fun `with no Wi-Fi there is nothing to scan, not the VPN or the mobile network`() {
    val isLan = { n: String -> n == "wifi" }
    assertNull(PlatformNetwork.pickLan("vpn", listOf("vpn", "mobile"), isLan))
    assertEquals("wifi", PlatformNetwork.pickLan("vpn", listOf("vpn", "wifi"), isLan))
    assertEquals("wifi", PlatformNetwork.pickLan("wifi", emptyList(), isLan))
  }

  @Test
  fun `a VPN carries an address only when its closest route goes into the tunnel`() {
    val everything = VpnRoute(prefixLength = 0, matches = true, unicast = true)
    val lanLeftOut = VpnRoute(prefixLength = 24, matches = true, unicast = false)
    val otherNet = VpnRoute(prefixLength = 8, matches = false, unicast = true)
    assertTrue(PlatformNetwork.vpnTakes(listOf(everything, otherNet)))
    assertFalse(PlatformNetwork.vpnTakes(listOf(everything, lanLeftOut)))
    assertFalse(PlatformNetwork.vpnTakes(listOf(otherNet)))
  }

  @Test
  fun `the phone's own hotspot is a LAN only while the phone has no network at all`() {
    val lan = InetAddress.getByName("192.168.43.1")
    for (name in listOf("wlan0", "wlan2", "ap0", "swlan0", "softap0")) {
      assertTrue(name, PlatformNetwork.isHotspot(false, name, lan))
    }
    assertFalse(PlatformNetwork.isHotspot(true, "ap0", lan))
    for (name in listOf("rmnet_data0", "tun0", "p2p0", "rndis0", "apcli_x")) {
      assertFalse(name, PlatformNetwork.isHotspot(false, name, lan))
    }
    assertFalse(PlatformNetwork.isHotspot(false, "wlan0", InetAddress.getByName("100.64.0.5")))
  }
}
