package expo.modules.designmedia.core

import expo.modules.designmedia.applink.SiblingPackages
import org.junit.Assert.assertEquals
import org.junit.Test

class HaloFaceTest {
  @Test fun theFaceGoesToHalosOwnActionOnly() {
    assertEquals("com.haroon.halo.action.ADD_FACE", HaloFace.ACTION)
    assertEquals(SiblingPackages.HALO, HaloFace.HALO_PACKAGE)
  }

  @Test fun onlyAnAddedAnswerCountsAsAdded() {
    assertEquals("added", HaloFace.outcome(true, "added"))
    assertEquals("cancelled", HaloFace.outcome(false, "cancelled"))
    assertEquals("cancelled", HaloFace.outcome(false, null)) // Back, or Halo closed by the phone
    assertEquals("cancelled", HaloFace.outcome(false, "added"))
    assertEquals("refused", HaloFace.outcome(false, "refused"))
  }

  @Test fun aHandOffThatDidNotStartSaysWhy() {
    assertEquals("missing", HaloFace.notStarted(installed = false, signaturesMatch = false))
    assertEquals("old", HaloFace.notStarted(installed = true, signaturesMatch = true))
    assertEquals("refused", HaloFace.notStarted(installed = true, signaturesMatch = false))
  }
}
