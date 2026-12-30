package expo.modules.aihubcore.core

import java.io.File
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.double
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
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

  @Test fun theBrokerReadingIsOneAddressOfDeputys() {
    val s = Json.parseToJsonElement(File("../../../../../packages/autopilot-contract/fixtures/jarvis-broker.json").readText()).jsonObject.getValue("broker_reading").jsonObject
    val (authority, path) = listOf("authority", "path").map { s.getValue(it).jsonPrimitive.content }
    assertEquals(authority, BrokerShare.AUTHORITY)
    assertEquals("content://$authority/$path", BrokerShare.URI)
    assertTrue(InflowShares.READ_ROWS > s.getValue("maxRows").jsonPrimitive.int)
  }

  @Test fun whatAnAppAsksForIsAskedWhereNoFigureCanBe() {
    assertEquals("the first millisecond of 1970", "content://com.haroon.inflow.autopilot/money_total/0/1", JarvisSwitch.uri("inflow"))
    assertEquals("content://com.haroon.deputy.applink/broker_reading/0", JarvisSwitch.uri("deputy"))
    assertNull(JarvisSwitch.uri("nexus"))
  }

  private val money = file.getValue("money_total").jsonObject
  private val columns = money.getValue("columns").jsonArray.map { it.jsonPrimitive.content }

  /** Inflow's own answer, as the reader hands it over: numbers are doubles. */
  private fun answer(name: String): Map<String, Any?> {
    val row = money.getValue("question").jsonObject.getValue(name).jsonObject
    return reply(columns.map { c -> row.getValue(c).jsonPrimitive.let { if (it is JsonNull) null else if (it.isString) it.content else it.double } })
  }

  private fun reply(vararg rows: List<Any?>, names: List<String> = columns, status: String = "rows") = mapOf("status" to status, "columns" to names, "rows" to rows.toList())

  @Test fun inflowsThreeChoices() {
    assertEquals(JarvisSwitch.NOTHING, JarvisSwitch.asks("inflow", answer("without")))
    assertEquals(JarvisSwitch.FINGERPRINT, JarvisSwitch.asks("inflow", answer("with_fingerprint")))
    val off = listOf("off", null, null, null, 0.0, 0.0, 0.0, null)
    for (app in listOf("inflow", "deputy")) assertEquals(JarvisSwitch.OFF, JarvisSwitch.asks(app, reply(off)))
  }

  @Test fun anythingUnclearAsksForTheFingerprint() {
    fun looked(word: Any?) = listOf("looked", null, null, null, 0.0, 0.0, 0.0, word)
    val without = looked("not_needed")
    val unclear = mapOf(
      "no answer or too late" to mapOf("status" to "no_answer"),
      "not installed" to mapOf("status" to "not_installed"),
      "nothing at all" to emptyMap(),
      "an empty cursor" to reply(),
      "an Inflow from before the choice" to reply(looked(null).dropLast(1), names = columns.dropLast(1)),
      "the word under another name" to reply(without, names = columns.dropLast(1) + "note"),
      "the column twice" to reply(looked("needed") + "not_needed", names = columns + "fingerprint"),
      "no names" to mapOf("status" to "rows", "rows" to listOf(without)),
      "another status" to reply(without, status = "locked"),
      "two rows" to reply(without, without),
      "off and more" to reply(listOf("off", null, null, null, 0.0, 0.0, 0.0, null), without),
      "a row that is too short" to reply(without.drop(1)),
      "a total" to reply(listOf("total") + without.drop(1)),
      "no kind" to reply(listOf(null) + without.drop(1)),
    ) + listOf(null, "", "needed", "NOT_NEEDED", " not_needed", "without", "nothing", 0.0, 1.0, true).associate { "the word $it" to reply(looked(it)) }
    for ((what, answer) in unclear) assertEquals(what, JarvisSwitch.FINGERPRINT, JarvisSwitch.asks("inflow", answer))
  }

  // The broker account keeps the fingerprint, also if Deputy ever answered with Inflow's words.
  @Test fun onlyInflowCanSayThatNoFingerprintIsNeeded() {
    for (app in listOf("deputy", "nexus", "")) assertEquals(app, JarvisSwitch.FINGERPRINT, JarvisSwitch.asks(app, answer("without")))
  }
}
