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

  // The list's own copy of the screens, read from the same folder.
  private val vaultScreen = File("../../../src/VaultScreen.tsx")

  private fun doesNotTouch(name: String) {
    val body = function(name)
    assertFalse("$name must not touch the vault", "vault()" in body || "touch()" in body)
    assertTrue("$name must still read through the vault's expiry check", "VaultHolder.get(context)" in body)
  }

  // A background sync makes the list re-read itself and the status; that is not the owner using the vault.
  @Test fun theListReReadAfterASyncDoesNotCountAsUse() {
    doesNotTouch("peekRows")
    doesNotTouch("peekStatus")
    assertTrue("VaultScreen not found from ${File(".").absoluteFile}", vaultScreen.isFile)
    val text = vaultScreen.readText()
    val start = text.indexOf("addSyncListener(")
    assertTrue("no sync listener in VaultScreen", start >= 0)
    val listener = text.substring(start, text.indexOf("});", start))
    assertFalse("the sync listener must not read through a touching call", Regex("Vault\\.rows\\(|Vault\\.getStatus\\(|refresh\\(\\)").containsMatchIn(listener))
    assertTrue("the sync listener re-reads quietly", "peek" in listener || "Quietly" in listener)
  }

  @Test fun theLiveCodeTickDoesNotCountAsUse() {
    val body = function("totpCode")
    assertFalse("totpCode must not touch the vault: it runs every second", "vault()" in body || "touch()" in body)
    assertTrue("totpCode must still read through the vault's expiry check", "VaultHolder.get(context)" in body)
  }
}
