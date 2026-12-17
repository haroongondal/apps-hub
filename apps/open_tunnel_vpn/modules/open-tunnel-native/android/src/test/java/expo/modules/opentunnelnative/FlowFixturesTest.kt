package expo.modules.opentunnelnative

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
 * TunnelWall's side of the shield flow (packages/app-link-contract/fixtures/flows/shield.json): the rows it serves equal the fixture,
 * which Inflow's, Deputy's and Halo's tests read.
 */
class FlowFixturesTest {
  private val f: JsonObject = File("../../../../../packages/app-link-contract/fixtures/flows/shield.json").also {
    // Gradle runs module unit tests from the module's android/ folder: five levels up is the repo root.
    assertTrue("fixture not found from ${File(".").absoluteFile}", it.isFile)
  }.let { Json.parseToJsonElement(it.readText()).jsonObject }

  @Test fun theShieldRowsTunnelWallServesEqualTheFixture() {
    val columns = f.getValue("columns").jsonArray.map { it.jsonPrimitive.content }
    assertEquals(ShieldLink.SHIELD_COLUMNS.toList(), columns)
    for (c in f.getValue("cases").jsonArray.map { it.jsonObject }) {
      val name = c.getValue("name").jsonPrimitive.content
      val s = c["state"]?.takeIf { it !is JsonNull }?.jsonObject
      val state = s?.let { ShieldState((it["on"] as JsonPrimitive).content == "true", (it["untrusted"] as JsonPrimitive).content == "true", it.getValue("sinceMs").jsonPrimitive.content.toLong()) }
      val rows = ShieldLink.shieldRows(state, (c["networkWatched"] as JsonPrimitive).content == "true").map { r -> r.map { (it as Number).toLong() } }
      val want = c.getValue("rows").jsonArray.map { r -> columns.map { r.jsonObject.getValue(it).jsonPrimitive.content.toLong() } }
      assertEquals(name, want, rows)
    }
  }
}
