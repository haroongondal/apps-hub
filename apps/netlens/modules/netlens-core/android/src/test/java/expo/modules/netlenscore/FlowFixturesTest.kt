package expo.modules.netlenscore

import java.io.File
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * HomeNet's side of the home flow (packages/app-link-contract/fixtures/flows/homenet.json): the who_is_home and new_devices rows it serves
 * equal the fixture, which Halo's and Inflow's tests read. No address crosses, and sharing off serves nothing.
 */
class FlowFixturesTest {
  private val f: JsonObject = File("../../../../../packages/app-link-contract/fixtures/flows/homenet.json").also {
    // Gradle runs module unit tests from the module's android/ folder: five levels up is the repo root.
    assertTrue("fixture not found from ${File(".").absoluteFile}", it.isFile)
  }.let { Json.parseToJsonElement(it.readText()).jsonObject }

  private fun JsonObject.str(k: String) = (this[k] as? JsonPrimitive)?.takeIf { it.isString }?.content
  private fun JsonObject.num(k: String) = (this[k] as? JsonPrimitive)?.takeIf { !it.isString }?.content?.toLongOrNull()
  private fun JsonObject.flag(k: String) = (this[k] as JsonPrimitive).content == "true"

  private val stateJson = f.getValue("state").jsonObject
  private val settings = stateJson.getValue("settings").jsonObject
  private val state = HomeWatchState(
    settings = HomeSettings(whoIsHome = settings.flag("whoIsHome"), newDevices = settings.flag("newDevices"), share = settings.flag("share")),
    people = stateJson.getValue("people").jsonArray.map { it.jsonObject }.map {
      PersonWatch(it.str("label")!!, it.getValue("ips").jsonArray.map { ip -> ip.jsonPrimitive.content }, Presence.State(it.flag("present"), it.num("misses")!!.toInt(), it.num("lastSeenAt")!!))
    },
    alerts = stateJson.getValue("alerts").jsonArray.map { it.jsonObject }.map {
      NewDevices.Alert(it.str("ip")!!, it.num("firstSeenAt")!!, it.str("label")!!, it.flag("acknowledged"), it.num("acknowledgedAt"))
    },
  )

  private fun table(name: String, rows: List<Array<Any>>, columns: Array<String>): List<Map<String, Any?>> {
    val t = f.getValue(name).jsonObject
    assertEquals(columns.toList(), t.getValue("columns").jsonArray.map { it.jsonPrimitive.content })
    assertEquals(name, t.getValue("rows").jsonArray.map { r -> columns.associateWith { k -> r.jsonObject.getValue(k).jsonPrimitive.let { if (it.isString) it.content else it.content.toLong() } } },
      rows.map { r -> columns.toList().zip(r.map { if (it is Int) it.toLong() else it }).toMap() })
    return rows.map { r -> columns.toList().zip(r.toList()).toMap() }
  }

  @Test fun theRowsHomeNetServesEqualTheFixtureAndHoldNoAddress() {
    val served = table("whoIsHome", HomeShareRows.whoIsHome(state), HomeShareRows.WHO_IS_HOME_COLUMNS) +
      table("newDevices", HomeShareRows.newDevices(state), HomeShareRows.NEW_DEVICES_COLUMNS)
    val ips = state.people.flatMap { it.ips } + state.alerts.map { it.ip }
    val ipv4 = Regex("\\b\\d{1,3}(\\.\\d{1,3}){3}\\b")
    val mac = Regex("(?i)\\b[0-9a-f]{2}([:-][0-9a-f]{2}){5}\\b")
    for (row in served) for (v in row.values.filterIsInstance<String>()) {
      assertTrue("$row", ips.none { v.contains(it) } && !ipv4.containsMatchIn(v) && !mac.containsMatchIn(v))
    }
  }

  @Test fun sharingOffServesNothing() {
    val off = state.copy(settings = state.settings.copy(share = false))
    assertTrue(HomeShareRows.whoIsHome(off).isEmpty() && HomeShareRows.newDevices(off).isEmpty())
    assertTrue(HomeShareRows.whoIsHome(state.copy(settings = state.settings.copy(whoIsHome = false))).isEmpty())
    assertTrue(HomeShareRows.newDevices(state.copy(settings = state.settings.copy(newDevices = false))).isEmpty())
    assertEquals(JsonNull, JsonNull)
  }
}
