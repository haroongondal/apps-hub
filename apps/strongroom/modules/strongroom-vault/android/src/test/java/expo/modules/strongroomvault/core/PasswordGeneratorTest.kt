package expo.modules.strongroomvault.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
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

  // A box that holds 16 characters cut a 20-character suggestion to its first 16, which can lose the one digit or symbol a site asks
  // for, and the save then kept the cut one. The suggestion fits the smallest box it fills; a box under 8 gets none.
  @Test fun theSuggestionFitsTheBoxesItFills() {
    assertEquals(20, PasswordGenerator.lengthFor(listOf(null, null)))
    assertEquals(20, PasswordGenerator.lengthFor(listOf(100)))
    assertEquals(16, PasswordGenerator.lengthFor(listOf(null, 16)))
    assertEquals(12, PasswordGenerator.lengthFor(listOf(30, 12)))
    assertEquals(8, PasswordGenerator.lengthFor(listOf(8)))
    assertNull(PasswordGenerator.lengthFor(listOf(7)))
    assertNull(PasswordGenerator.lengthFor(listOf(null, 4)))
    repeat(200) {
      val p = PasswordGenerator.generate(PasswordGenerator.lengthFor(listOf(12))!!)
      assertEquals(p, 12, p.length)
      assertTrue(p, p.any { it in 'A'..'Z' } && p.any { it in 'a'..'z' } && p.any { it in '0'..'9' } && p.any { it in "!@#%-_" })
    }
  }
}
