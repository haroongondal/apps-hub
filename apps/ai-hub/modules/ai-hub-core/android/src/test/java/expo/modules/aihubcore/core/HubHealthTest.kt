package expo.modules.aihubcore.core

import java.io.File
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class HubHealthTest {
  private val share = Json.parseToJsonElement(File("../../../../../packages/app-link-contract/fixtures/app-health.share.json").readText()).jsonObject
  private fun source(path: String) = File("src/main/$path").readText()

  @Test fun theProviderServesExactlyTheHealthShare() {
    assertEquals(share.getValue("path").jsonPrimitive.content, HubHealth.PATH)
    assertEquals(share.getValue("columns").jsonArray.map { it.jsonPrimitive.content }, HubHealth.COLUMNS.toList())
    assertTrue(HubHealth.MAX_ROWS <= share.getValue("maxRows").jsonPrimitive.int)
    assertEquals("com.haroon.aihub.applink", HubHealth.AUTHORITY)
    assertEquals("ai-hub", HubHealth.APP_ID)
  }

  @Test fun theRowHasNoAccessibilityNoListenerNoAiSourceAndNoKeyData() {
    assertArrayEquals(arrayOf<Any?>("ai-hub", null, null, "none", 5L), HubHealth.row(5L))
    assertArrayEquals(arrayOf<Any?>("ai-hub", null, null, "none", null), HubHealth.row(null))
    assertArrayEquals(arrayOf<Any?>("ai-hub", null, null, "none", null), HubHealth.row(0L))
    assertEquals(HubHealth.COLUMNS.size, HubHealth.row(1L).size)
  }

  @Test fun theHeartbeatIsWrittenOnOpenAndThenAtMostOncePerMinute() {
    assertTrue("first ever", HubHealth.shouldBeat(1_000, null, force = false))
    assertTrue("opening the hub always writes", HubHealth.shouldBeat(1_001, 1_000, force = true))
    assertFalse("a call right after", HubHealth.shouldBeat(1_000 + HubHealth.BEAT_EVERY_MS - 1, 1_000, force = false))
    assertTrue("a call a minute later", HubHealth.shouldBeat(1_000 + HubHealth.BEAT_EVERY_MS, 1_000, force = false))
    assertTrue("a clock that went back", HubHealth.shouldBeat(500, 1_000, force = false))
  }

  @Test fun aQueryNeverWritesTheHeartbeatAndChecksTheCallerFirst() {
    val provider = source("java/expo/modules/aihubcore/android/HubLinkProvider.kt")
    val query = provider.substringAfter("override fun query(").substringBefore("override fun insert(")
    assertTrue(query.contains("Heartbeat.lastSeenAt("))
    assertTrue(!query.contains("Heartbeat.beat(") && !query.contains(".edit()"))
    assertTrue("allowed() comes first", query.indexOf("AppLinkCaller.allowed") in 0 until query.indexOf("HubHealth.row"))
    val rest = provider.substringAfter("override fun insert(").substringBefore("/** When the hub")
    assertEquals(3, Regex("UnsupportedOperationException").findAll(rest).count())
  }

  @Test fun theManifestDeclaresTheProviderBehindTheSignaturePermissionAndKeepsTheHubService() {
    val m = source("AndroidManifest.xml")
    assertTrue(m.contains("""<uses-permission android:name="com.haroon.permission.AUTOPILOT" />"""))
    val provider = m.substringAfter("<provider").substringBefore("/>")
    assertTrue(provider.contains("expo.modules.aihubcore.android.HubLinkProvider"))
    assertTrue(provider.contains("""android:authorities="com.haroon.aihub.applink""""))
    assertTrue(provider.contains("""android:readPermission="com.haroon.permission.AUTOPILOT""""))
    assertTrue(provider.contains("""android:writePermission="com.haroon.permission.AUTOPILOT""""))
    assertEquals(1, Regex("<provider").findAll(m).count())
    assertTrue(m.contains("""<permission android:name="com.haroon.permission.AI_HUB" android:protectionLevel="signature" />"""))
    assertTrue(m.contains("""android:permission="com.haroon.permission.AI_HUB""""))
  }

  @Test fun theHeartbeatIsWrittenWhenTheHubOpensAndWhenItServesAnAllowedCall() {
    val module = source("java/expo/modules/aihubcore/AiHubCoreModule.kt")
    assertTrue(module.contains("Heartbeat.beat(it, force = true)"))
    val service = source("java/expo/modules/aihubcore/android/AiHubService.kt")
    assertTrue(service.contains("Heartbeat.beat(this@AiHubService)"))
  }
}
