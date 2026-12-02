package expo.modules.opentunnelnative

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ShieldReadersTest {
  @Test fun haloInflowAndDeputyReadTheShield() {
    assertTrue(ShieldLink.shieldReader(arrayOf("com.haroon.halo")))
    assertTrue(ShieldLink.shieldReader(arrayOf("com.haroon.inflow")))
    assertTrue(ShieldLink.shieldReader(arrayOf("com.haroon.deputy")))
  }

  @Test fun anyOtherSignedSiblingGetsNoRow() {
    for (pkg in listOf("com.haroon.store", "com.haroon.pdfeditor", "com.haroon.clipboard", "app.netlens", "com.opentunnel.open_tunnel_vpn")) {
      assertFalse(pkg, ShieldLink.shieldReader(arrayOf(pkg)))
    }
  }

  @Test fun anUnknownOrSharedUidIsRefused() {
    assertFalse(ShieldLink.shieldReader(null))
    assertFalse(ShieldLink.shieldReader(emptyArray()))
    assertFalse(ShieldLink.shieldReader(arrayOf("com.haroon.halo", "com.haroon.inflow")))
    assertFalse(ShieldLink.shieldReader(arrayOf("com.haroon.halo.evil")))
  }
}
