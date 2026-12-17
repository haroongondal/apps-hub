package expo.modules.designmedia.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class FrameRateTest {
  @Test
  fun anIntIsKept() {
    assertEquals(30, frameRateOf(30))
    assertEquals(960, frameRateOf(960)) // slow motion
  }

  @Test
  fun aDecimalOrFloatRoundsToTheNearestFrame() {
    assertEquals(30, frameRateOf(29.97f))
    assertEquals(24, frameRateOf(23.976))
    assertEquals(60, frameRateOf("59.94"))
    assertEquals(25, frameRateOf(" 25 "))
  }

  @Test
  fun aFractionIsDivided() {
    assertEquals(30, frameRateOf("30000/1001"))
    assertEquals(24, frameRateOf("24000/1001"))
    assertEquals(25, frameRateOf("25/1"))
  }

  @Test
  fun missingOrAbsurdGivesTheDefault() {
    assertNull(frameRateOf(null))
    for (bad in listOf<Any>(0, -30, 0.4f, Float.NaN, Double.POSITIVE_INFINITY, 5000, "", "abc", "30/0", "0/0", "1/2/3", "-25", true)) {
      assertEquals("$bad", 30, frameRateOf(bad, default = 30))
      assertNull("$bad", frameRateOf(bad))
    }
  }
}
