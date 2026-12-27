package expo.modules.haloengine.core

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ScreenTurnsTest {
  private val screens = ScreenTurns()

  @Test fun aClosedScreenFreesReactNative() {
    assertTrue(screens.mayFree(screens.opened(), finishing = true))
  }

  @Test fun aQuickReopenKeepsIt() {
    // Android may destroy the closed screen only after the next one is already showing.
    val closed = screens.opened()
    val reopened = screens.opened()
    assertFalse("the new screen would stay blank", screens.mayFree(closed, finishing = true))
    assertTrue("closing the new one frees it", screens.mayFree(reopened, finishing = true))
  }

  @Test fun aScreenThatIsOnlyRebuiltOrInTheBackKeepsIt() {
    // Back and Home only move the app to the back since Android 12, and a rebuilt screen is not finishing either.
    assertFalse(screens.mayFree(screens.opened(), finishing = false))
  }
}
