package expo.modules.opentunnelnative.firewall

import org.junit.Assert.assertEquals
import org.junit.Test

class PrivateDnsTest {

  @Test
  fun hostnameIsStrictAndOffIsOff() {
    assertEquals("strict", PrivateDns.mode("hostname"))
    assertEquals("off", PrivateDns.mode("off"))
  }

  @Test
  fun opportunisticAndUnsetAreAutomatic() {
    assertEquals("automatic", PrivateDns.mode("opportunistic"))
    assertEquals("automatic", PrivateDns.mode(null))
  }

  @Test
  fun anUnsetModeFollowsTheDefaultModeLikeAndroidDoes() {
    // Android reads private_dns_default_mode when private_dns_mode is unset or empty (a carrier can default to off).
    assertEquals("off", PrivateDns.mode(null, "off"))
    assertEquals("off", PrivateDns.mode("", "off"))
    assertEquals("strict", PrivateDns.mode(null, "hostname"))
    assertEquals("automatic", PrivateDns.mode(null, "opportunistic"))
    assertEquals("automatic", PrivateDns.mode("", ""))
  }

  @Test
  fun aSetModeWinsOverTheDefaultMode() {
    assertEquals("automatic", PrivateDns.mode("opportunistic", "off"))
    assertEquals("strict", PrivateDns.mode("hostname", "off"))
    assertEquals("off", PrivateDns.mode("off", "opportunistic"))
  }

  @Test
  fun theProviderIsTrimmedAndBlankIsNone() {
    assertEquals("dns.google", PrivateDns.provider("strict", "  dns.google \n"))
    assertEquals(null, PrivateDns.provider("strict", "   "))
    assertEquals(null, PrivateDns.provider("strict", null))
    assertEquals(null, PrivateDns.provider("automatic", "dns.google"))
    assertEquals(null, PrivateDns.provider("off", "dns.google"))
  }
}
