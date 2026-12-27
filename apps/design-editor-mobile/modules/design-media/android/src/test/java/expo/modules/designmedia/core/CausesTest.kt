package expo.modules.designmedia.core

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class CausesTest {
  private class GlException(message: String) : Exception(message)

  @Test fun everyCauseIsNamedWithItsPlaceAndNoMessageThatCouldHoldAFileName() {
    val driver = GlException("glError: invalid framebuffer operation")
    val chain = causeChain(IllegalStateException("content://media/42", IllegalArgumentException("/sdcard/DCIM/me.jpg", driver)))
    val parts = chain.split(" < ")
    assertTrue(chain, parts.size == 3 && parts[0].startsWith("IllegalStateException at CausesTest.") && parts[1].startsWith("IllegalArgumentException at CausesTest."))
    assertTrue(chain, parts[2].contains("GlException (glError: invalid framebuffer operation)"))
    assertFalse(chain, chain.contains("content://") || chain.contains("me.jpg"))
  }

  @Test fun aCauseThatPointsBackAtItselfEnds() {
    val a = IllegalStateException()
    a.initCause(RuntimeException(a))
    assertTrue(causeChain(a).split(" < ").size == 8)
  }
}
