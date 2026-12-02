package expo.modules.strongroomvault

import java.io.File
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

// DESIGN §6: auto-lock runs from the owner's last use. The entry screen asks for the live code once a second, so a
// code read that counted as use kept the vault open for as long as an entry with a code stayed on screen.
class AutoLockWiringTest {
  // Gradle runs module unit tests from the module's android/ folder.
  private val module = File("src/main/java/expo/modules/strongroomvault/StrongroomVaultModule.kt")

  private fun function(name: String): String {
    assertTrue("module not found from ${File(".").absoluteFile}", module.isFile)
    val text = module.readText()
    val start = text.indexOf("Function(\"$name\")")
    assertTrue("$name not found", start >= 0)
    val end = text.indexOf("Function(\"", start + 1).takeIf { it > 0 } ?: text.length
    return text.substring(start, end)
  }

  @Test fun theLiveCodeTickDoesNotCountAsUse() {
    val body = function("totpCode")
    assertFalse("totpCode must not touch the vault: it runs every second", "vault()" in body || "touch()" in body)
    assertTrue("totpCode must still read through the vault's expiry check", "VaultHolder.get(context)" in body)
  }
}
