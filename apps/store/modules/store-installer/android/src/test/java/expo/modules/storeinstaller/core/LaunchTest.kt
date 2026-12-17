package expo.modules.storeinstaller.core

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

class LaunchTest {
  private val known = listOf("com.haroon.deputy", "com.haroon.halo", "app.netlens")

  @Test fun opensOnlyAnAppInStoresOwnTable() {
    assertTrue(Launch.allowed("com.haroon.deputy", known, "com.haroon.store"))
    assertTrue(Launch.allowed("app.netlens", known, "com.haroon.store"))
    assertFalse(Launch.allowed("com.evil.app", known, "com.haroon.store"))
    assertFalse(Launch.allowed("", known, "com.haroon.store"))
    assertFalse(Launch.allowed("com.haroon.deputy.debug", known, "com.haroon.store"))
  }

  @Test fun neverOpensStoreItself() {
    assertFalse(Launch.allowed("com.haroon.store", known + "com.haroon.store", "com.haroon.store"))
  }

  @Test fun theOpenerChecksTheTableThenTheSignerBeforeItStartsAnything() {
    val src = File("src/main/java/expo/modules/storeinstaller/Opener.kt").readText()
    val allowed = src.indexOf("Launch.allowed(")
    val trusted = src.indexOf("AppLinkTarget.trustedActivity(context, intent, requireLinkPermission = false)")
    val start = src.indexOf("context.startActivity(")
    assertTrue(allowed in 0 until trusted && trusted < start)
    assertFalse("no extras cross", src.contains("putExtra"))
  }
}
