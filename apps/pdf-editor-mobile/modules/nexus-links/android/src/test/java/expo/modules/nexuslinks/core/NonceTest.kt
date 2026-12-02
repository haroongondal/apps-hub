package expo.modules.nexuslinks.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.security.SecureRandom

class NonceTest {
  @Test
  fun givesLowerCaseHexOfTheBytesAskedForWithinEightToThirtyTwo() {
    val r = SecureRandom()
    assertTrue(Regex("^[0-9a-f]{32}$").matches(Nonce.hex(r, 16)))
    assertEquals(16, Nonce.hex(r, 1).length)
    assertEquals(16, Nonce.hex(r, -5).length)
    assertEquals(64, Nonce.hex(r, 1000).length)
  }

  @Test
  fun eachCallIsFresh() {
    val r = SecureRandom()
    assertEquals(50, (1..50).map { Nonce.hex(r, 16) }.toSet().size)
    assertNotEquals(Nonce.hex(r, 16), Nonce.hex(r, 16))
  }
}
