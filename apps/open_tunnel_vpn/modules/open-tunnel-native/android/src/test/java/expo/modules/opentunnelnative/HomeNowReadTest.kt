package expo.modules.opentunnelnative

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class HomeNowReadTest {
  private val good = mapOf<String, Any?>("on_home" to 1L, "since" to 5L, "checked_at" to 9L)

  @Test fun anUntrustedProviderIsNeverQueried() {
    var asked = false
    assertNull(HomeNowRead.read({ false }) { asked = true; good })
    assertFalse(asked)
  }

  @Test fun aTrustCheckThatThrowsIsNotTrusted() {
    var asked = false
    assertNull(HomeNowRead.read({ throw SecurityException("no") }) { asked = true; good })
    assertFalse(asked)
  }

  @Test fun aTrustedRowPassesAsWholeNumbers() {
    assertEquals(mapOf("on_home" to 1L, "since" to 5L, "checked_at" to 9L), HomeNowRead.read({ true }) { good })
  }

  @Test fun noRowAFailedQueryOrAMissingColumnIsNoAnswer() {
    assertNull(HomeNowRead.read({ true }) { null })
    assertNull(HomeNowRead.read({ true }) { throw IllegalStateException("provider died") })
    assertNull(HomeNowRead.read({ true }) { good - "checked_at" })
    assertNull(HomeNowRead.read({ true }) { good + ("on_home" to "1") })
  }

  @Test fun extraColumnsNeverReachJs() {
    val read = HomeNowRead.read({ true }) { good + ("gateway" to "192.168.1.1") }
    assertEquals(HomeNowRead.COLUMNS.toSet(), read!!.keys)
  }

  @Test fun theReaderAsksHomeNetsOwnShareAndPackage() {
    // Gradle runs module unit tests from the module's android/ folder: five levels up is the repo root.
    val share = File("../../../../../packages/core/fixtures/home-now.share.json")
    assertTrue("fixture not found from ${File(".").absoluteFile}", share.isFile)
    val text = share.readText()
    assertTrue(text.contains("\"authority\": \"${HomeNowRead.AUTHORITY}\""))
    assertTrue(text.contains("\"path\": \"${HomeNowRead.PATH}\""))
    assertTrue(text.contains(HomeNowRead.COLUMNS.joinToString(", ") { "\"$it\"" }))
    assertTrue(File("../../../../../packages/core/fixtures/home-now.rules.json").readText().contains("\"package\": \"app.netlens\""))
  }
}
