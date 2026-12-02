package expo.modules.aihubcore.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class CallerPolicyTest {
  private val hub = "com.haroon.aihub"

  private fun decide(pkg: String, signed: Boolean = true, switches: Map<String, Boolean> = emptyMap()) =
    CallerPolicy.decide(pkg, signed, switches, hub)

  @Test fun strongroomDeniedEvenWhenSwitchedOn() {
    val d = decide("com.haroon.strongroom", switches = mapOf("com.haroon.strongroom" to true))
    assertTrue(d is Decision.Deny)
  }

  // A Strongroom proof build (-PstrongroomIdSuffix=.synctest) is Strongroom too, so it is refused and never listed for the owner.
  @Test fun everyStrongroomBuildIsDeniedButALookalikeNameIsNot() {
    for (pkg in listOf("com.haroon.strongroom", "com.haroon.strongroom.synctest", "com.haroon.strongroom.test")) {
      val d = decide(pkg, switches = mapOf(pkg to true))
      assertTrue(pkg, d is Decision.Deny && d.ask == null)
      assertTrue(pkg, CallerPolicy.isStrongroom(pkg))
    }
    assertEquals(Decision.Allow, decide("com.haroon.strongroomx", switches = mapOf("com.haroon.strongroomx" to true)))
    assertEquals(false, CallerPolicy.isStrongroom("com.haroon.strongroomx"))
  }

  @Test fun differentSignatureDenied() {
    assertTrue(decide("com.haroon.nexus", signed = false) is Decision.Deny)
  }

  @Test fun switchedOffDenied() {
    assertTrue(decide("com.haroon.nexus", switches = mapOf("com.haroon.nexus" to false)) is Decision.Deny)
  }

  @Test fun unknownAppDefaultsOffAndAsksTheOwner() {
    assertEquals(Decision.Deny(CallerPolicy.NOT_ON, ask = "com.haroon.nexus"), decide("com.haroon.nexus"))
  }

  @Test fun switchedOnAllowed() {
    assertEquals(Decision.Allow, decide("com.haroon.nexus", switches = mapOf("com.haroon.nexus" to true)))
  }

  @Test fun onlyAnUndecidedSameSignedAppIsListedForTheOwner() {
    assertEquals(null, (decide("com.haroon.nexus", signed = false) as Decision.Deny).ask)
    assertEquals(null, (decide("com.haroon.nexus", switches = mapOf("com.haroon.nexus" to false)) as Decision.Deny).ask)
    assertEquals(null, (decide("com.haroon.strongroom") as Decision.Deny).ask)
  }

  @Test fun hubAllowed() {
    assertEquals(Decision.Allow, decide(hub))
  }
}
