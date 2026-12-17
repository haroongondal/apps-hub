package expo.modules.clipboardcore.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class CaptureGateTest {
  @Test fun `the same clip twice in a row is skipped`() {
    assertTrue(CaptureGate.skip("TYPE_VIEW_CLICKED", 7, last = 7, dismissed = null))
    assertTrue(CaptureGate.skip("app", 7, last = 7, dismissed = null))
  }

  @Test fun `a deleted clip is not brought back by opening the app`() {
    assertTrue(CaptureGate.skip("app", 7, last = null, dismissed = 7))
  }

  @Test fun `a deliberate copy of a deleted clip is saved again`() {
    assertFalse(CaptureGate.skip("TYPE_VIEW_CLICKED", 7, last = null, dismissed = 7))
    assertFalse(CaptureGate.skip("TYPE_NOTIFICATION_STATE_CHANGED", 7, last = null, dismissed = 7))
  }

  @Test fun `different text is always saved`() {
    assertFalse(CaptureGate.skip("app", 8, last = 7, dismissed = 7))
  }
}

class CaptureGateClaimTest {
  // An image claims its fingerprint before the slow read so the next app open does not read it again; the row made after the read
  // must not then be refused as a repeat of that same claim (every image clip was dropped this way).
  @Test fun `an image row is not refused by its own claim`() {
    assertFalse(CaptureGate.skip("TYPE_VIEW_CLICKED", 7, last = 7, dismissed = null, claimed = true))
    assertFalse(CaptureGate.skip("app", 7, last = 7, dismissed = null, claimed = true))
  }

  @Test fun `a claimed image the owner deleted is still not brought back by opening the app`() {
    assertTrue(CaptureGate.skip("app", 7, last = 7, dismissed = 7, claimed = true))
  }
}

class CaptureGateForgetTest {
  // Delete the newest clip, a one-time code still on the clipboard, then open the app: the code was saved again (forget cleared the only
  // memory of it, and a hidden clip leaves no hash on disk).
  @Test fun `a deleted hidden clip is not brought back by opening the app in the same process`() {
    val code = "482913".hashCode()
    val forgotten = CaptureGate.forget(null, last = code)
    assertEquals(CaptureGate.Forgotten(disk = null, memory = code), forgotten)
    assertTrue(CaptureGate.skip("app", code, last = null, dismissed = forgotten.disk, dismissedHidden = forgotten.memory))
    // A deliberate copy of it is still saved, as for a text clip.
    assertFalse(CaptureGate.skip("TYPE_VIEW_CLICKED", code, last = null, dismissed = forgotten.disk, dismissedHidden = forgotten.memory))
  }

  @Test fun `a deleted text clip is remembered on disk by its text, and nothing in memory`() {
    assertEquals(CaptureGate.Forgotten(disk = "hello".hashCode(), memory = null), CaptureGate.forget("hello", last = 7))
  }
}

