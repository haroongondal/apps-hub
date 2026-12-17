package expo.modules.aihubcore.android

import android.content.pm.PackageManager
import expo.modules.aihubcore.core.CallerPolicy
import expo.modules.aihubcore.core.Decision
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

// Callers.identify reads the uid's packages and the signature check from Android; Callers.from is the whole decision over them.
class CallersTest {
  private val hub = "com.haroon.aihub"
  private val inflow = "com.haroon.inflow"
  private val on = mapOf(inflow to true)
  private val match = PackageManager.SIGNATURE_MATCH

  @Test fun anAppTheOwnerTurnedOnIsServedOnlyOnASignatureMatch() {
    val c = Callers.from(10_201, listOf(inflow), match, on, hub)
    assertEquals(Decision.Allow, c.decision)
    assertEquals(inflow, c.pkg)
    assertEquals(10_201, c.uid)
    for (r in listOf(PackageManager.SIGNATURE_NEITHER_SIGNED, PackageManager.SIGNATURE_FIRST_NOT_SIGNED, PackageManager.SIGNATURE_SECOND_NOT_SIGNED, PackageManager.SIGNATURE_NO_MATCH, PackageManager.SIGNATURE_UNKNOWN_PACKAGE))
      assertTrue("$r", Callers.from(10_201, listOf(inflow), r, on, hub).decision is Decision.Deny)
  }

  @Test fun aUidWithNoPackagesIsRefusedAndNamesNoPackage() {
    for (pkgs in listOf(null, emptyList<String>())) {
      val c = Callers.from(10_201, pkgs, match, on, hub)
      assertTrue(c.decision is Decision.Deny)
      assertEquals("", c.pkg)
    }
  }

  @Test fun aSharedUidIsRefusedWhenAnyOfItsPackagesIs() {
    assertTrue(Callers.from(10_201, listOf(inflow, CallerPolicy.STRONGROOM), match, on, hub).decision is Decision.Deny)
    assertTrue(Callers.from(10_201, listOf(inflow, "com.haroon.other"), match, on, hub).decision is Decision.Deny)
    assertEquals(inflow, Callers.from(10_201, listOf(inflow, "com.haroon.other"), match, on, hub).pkg)
  }
}
