package expo.modules.nexuslinks.core

import java.io.File
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Nexus's Kotlin hop in the cross-app flows (packages/app-link-contract/fixtures/flows): the extras Nexus's TypeScript builds cross the
 * React Native bridge (numbers as doubles) into intents Inflow and Deputy accept, and the rows Clipboard, Deputy and Inflow serve pass
 * Nexus's strict readers whole.
 */
class FlowFixturesTest {
  private fun flow(name: String): JsonObject {
    // Gradle runs module unit tests from the module's android/ folder: five levels up is the repo root.
    val f = File("../../../../../packages/app-link-contract/fixtures/flows/$name")
    assertTrue("fixture not found from ${File(".").absoluteFile}", f.isFile)
    return Json.parseToJsonElement(f.readText()).jsonObject
  }

  // What Expo hands startLink: every JS number as a Double, arrays as lists.
  private fun bridge(e: JsonElement?): Any? = when (e) {
    null, is JsonNull -> null
    is JsonArray -> e.map(::bridge)
    is JsonObject -> e.mapValues { bridge(it.value) }
    is JsonPrimitive -> if (e.isString) e.content else e.content.toDouble()
  }

  // What a cursor gives the reader: integers as Long.
  private fun cell(e: JsonElement?): Any? = when (e) {
    null, is JsonNull -> null
    is JsonPrimitive -> if (e.isString) e.content else e.content.toLong()
    else -> throw AssertionError("not a cell: $e")
  }

  @Suppress("UNCHECKED_CAST")
  private fun js(e: JsonElement?): Map<String, Any?> = bridge(e) as Map<String, Any?>

  private fun intentExtras(extras: Map<String, Any?>): Map<String, Any?> = extras.mapValues { (_, v) -> if (v is Double) v.toLong() else v }

  private fun plans(): List<Pair<String, JsonElement?>> {
    val minutes = flow("minutes-actions.json")
    return minutes.getValue("addTodo").jsonArray.map { "com.haroon.inflow.action.ADD_TODO" to it.jsonObject["extras"] } +
      minutes.getValue("addTodos").jsonArray.map { "com.haroon.inflow.action.ADD_TODOS" to it.jsonObject["extras"] } +
      minutes.getValue("addMedicine").jsonArray.map { "com.haroon.inflow.action.ADD_MEDICINE" to it.jsonObject["extras"] } +
      flow("propose-task.json").getValue("nexusItems").jsonArray.map { "com.haroon.deputy.action.PROPOSE_TASK" to it.jsonObject["extras"] } +
      listOf("com.haroon.inflow.action.LINK_RECEIPT" to flow("receipt-link.json")["extras"])
  }

  @Test fun everyActionNexusBuildsCrossesTheBridgeIntoAnExplicitIntentWithWholeNumbers() {
    for ((action, e) in plans()) {
      if (e == null || e is JsonNull) continue // no button
      val plan = Links.plan(action, js(e))
      assertTrue("$action $e: $plan", plan is Links.Plan.Start)
      val start = plan as Links.Plan.Start
      assertEquals(Links.TARGETS.getValue(action).pkg, start.pkg)
      assertEquals(action, start.action)
      // Long, never Double: Inflow and Deputy read whole-number extras as Long.
      assertEquals("$action $e", intentExtras(js(e)), start.extras)
      assertTrue(start.extras.values.none { it is Double })
    }
  }

  @Test fun theSharesNexusReadsPassItsStrictReadersWhole() {
    val sets = listOf(
      "clipboard.pinned" to flow("clipboard-pinned.json").getValue("clips").jsonArray.mapNotNull { it.jsonObject["row"]?.takeIf { r -> r !is JsonNull } },
      "deputy.runs" to flow("deputy-runs.json").getValue("rows").jsonArray.toList(),
      "inflow.debits" to flow("receipt-link.json").getValue("debits").jsonArray.toList(),
    )
    for ((id, rows) in sets) {
      val spec = Readers.SPECS.getValue(id)
      val raw = rows.map { r -> spec.columns.map { (name, _) -> cell(r.jsonObject[name]) } }
      val read = Readers.rows(spec, raw)
      assertNotNull("$id: a strict read failed whole", read)
      assertEquals(id, raw.size, read!!.size)
      assertEquals(id, raw.map { row -> spec.columns.map { it.first }.zip(row).toMap() }, read)
    }
  }
}
