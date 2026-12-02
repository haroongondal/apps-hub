package expo.modules.strongroomvault.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class PasswordGeneratorTest {
  @Test fun is20CharsWithEveryClassAndNoLookAlikes() {
    repeat(200) {
      val p = PasswordGenerator.generate()
      assertEquals(p, 20, p.length)
      assertTrue(p, p.any { it in 'A'..'Z' } && p.any { it in 'a'..'z' } && p.any { it in '0'..'9' } && p.any { it in "!@#%-_" })
      assertTrue(p, p.none { it in "lIO01" })
    }
  }

  @Test fun differsEachTime() = assertNotEquals(PasswordGenerator.generate(), PasswordGenerator.generate())

  @Test fun lengthIsKeptBetween8And64() {
    assertEquals(8, PasswordGenerator.generate(3).length)
    assertEquals(64, PasswordGenerator.generate(500).length)
    assertEquals(32, PasswordGenerator.generate(32).length)
  }

  @Test fun noSymbolsMeansLettersAndDigitsOnly() {
    repeat(200) {
      val p = PasswordGenerator.generate(16, symbols = false)
      assertEquals(p, 16, p.length)
      assertTrue(p, p.all { it.isLetterOrDigit() })
      assertTrue(p, p.any { it in 'A'..'Z' } && p.any { it in 'a'..'z' } && p.any { it in '0'..'9' })
      assertTrue(p, p.none { it in "lIO01" })
    }
  }

  @Test fun symbolsOnEveryPasswordWhenAsked() {
    repeat(200) { val p = PasswordGenerator.generate(8, symbols = true); assertTrue(p, p.any { it in "!@#%-_" }) }
  }
}
