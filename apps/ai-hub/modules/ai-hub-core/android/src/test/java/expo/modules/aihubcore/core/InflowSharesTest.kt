package expo.modules.aihubcore.core

import java.io.File
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.long
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class InflowSharesTest {
  // Gradle runs module unit tests from the module's android/ folder: five levels up is the repo root.
  private val file = Json.parseToJsonElement(File("../../../../../packages/autopilot-contract/fixtures/jarvis.json").readText()).jsonObject

  @Test fun theAddressesAreTheContracts() {
    val shares = file.values.filterIsInstance<JsonObject>()
    assertEquals(shares.map { it.getValue("path").jsonPrimitive.content }.toSet(), InflowShares.PATHS)
    for (s in shares) {
      assertEquals(s.getValue("authority").jsonPrimitive.content, InflowShares.AUTHORITY)
      val example = s.getValue("example").jsonObject
      val (from, to) = listOf("from", "to").map { example.getValue(it).jsonPrimitive.long }
      val path = s.getValue("path").jsonPrimitive.content
      assertEquals("content://com.haroon.inflow.autopilot/$path/$from/$to", InflowShares.uri(path, from, to))
      assertTrue("a list over its cap is seen as one", InflowShares.READ_ROWS > s.getValue("maxRows").jsonPrimitive.int)
    }
  }

  @Test fun nothingElseIsAsked() {
    for (path in listOf("ask_items", "debits", "briefing", "suggestions", "money_total/1", "")) assertNull(path, InflowShares.uri(path, 1, 2))
    for ((from, to) in listOf(-1L to 5L, 5L to 5L, 6L to 5L, 0L to Long.MAX_VALUE)) assertNull("$from $to", InflowShares.uri("money_total", from, to))
  }
}
