package expo.modules.inflowcore.android

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

// The reader rule for "This Wi-Fi isn't trusted" (packages/app-link-contract/README.md). The glue needs a device, so this pins the source text.
class ShieldWifiWiringTest {
  private val src = File("src/main/java/expo/modules/inflowcore")   // Gradle runs module unit tests from the module's android/ folder

  private fun text(name: String) = File(src, name).also { assertTrue("$name not found from ${File(".").absoluteFile}", it.isFile) }.readLines().filterNot { it.trimStart().startsWith("//") }.joinToString("\n")

  @Test fun theShieldIsQueriedOnlyAfterTunnelWallIsTrusted() {
    val glue = text("android/ShieldWifi.kt")
    val trust = glue.indexOf("AppLinkTarget.trustedProvider(context, ShieldRead.AUTHORITY, SiblingPackages.TUNNELWALL)")
    assertTrue("no trust check", trust >= 0)
    assertTrue("the trust check is the first argument of ShieldRead.read", trust < glue.indexOf(".query(ShieldRead.URI)"))
    assertEquals(1, Regex("""\.query\(""").findAll(glue).count())
    assertTrue(glue.contains("}.getOrDefault(false)"))
  }

  @Test fun theModuleOnlyAnswersWhetherTheLineShows() {
    val module = text("InflowWifiModule.kt")
    assertEquals(1, Regex("""(Async)?Function\(""").findAll(module).count())
    assertTrue(module.contains("AsyncFunction(\"untrustedWifi\")"))
    assertTrue(module.contains("appContext.reactContext?.let(ShieldWifi::untrusted) ?: false"))
    assertTrue(File("../expo-module.config.json").readText().contains("\"expo.modules.inflowcore.InflowWifiModule\""))
  }

  @Test fun nothingInTheReaderWritesOrStarts() {
    val all = text("android/ShieldWifi.kt") + text("core/ShieldRead.kt") + text("InflowWifiModule.kt")
    for (bad in listOf("insert(", "update(", "delete(", "startActivity", "sendBroadcast", "putMeta", "setMeta")) assertTrue(bad, !all.contains(bad))
  }
}
