package expo.modules.clipboardcore.core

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
 * Clipboard's side of the pinned flow (packages/app-link-contract/fixtures/flows/clipboard-pinned.json): the rows it serves Nexus equal
 * the fixture, which Nexus's readers and SourceSync take from there. Codes, secrets, images, files and unpinned clips never cross.
 */
class FlowFixturesTest {
  private val f: JsonObject = File("../../../../../packages/app-link-contract/fixtures/flows/clipboard-pinned.json").also {
    // Gradle runs module unit tests from the module's android/ folder: five levels up is the repo root.
    assertTrue("fixture not found from ${File(".").absoluteFile}", it.isFile)
  }.let { Json.parseToJsonElement(it.readText()).jsonObject }

  private fun JsonObject.str(k: String) = (this[k] as? JsonPrimitive)?.takeIf { it.isString }?.content
  private fun JsonObject.num(k: String) = (this[k] as? JsonPrimitive)?.takeIf { !it.isString }?.content?.toLongOrNull()

  @Test fun thePinnedRowsClipboardServesNexusEqualTheFixture() {
    val columns = f.getValue("columns").jsonArray.map { it.jsonPrimitive.content }
    assertEquals(ClipLinks.PINNED_COLUMNS.toList(), columns)
    for (c in f.getValue("clips").jsonArray.map { it.jsonObject }) {
      val row = ClipLinks.pinnedRow(c.num("id")!!, c.str("kind")!!, c.str("text"), (c["pinned"] as JsonPrimitive).content == "true", c.num("pinnedAt")!!, c.str("source"))
      val want = c["row"]?.takeIf { it !is JsonNull }?.jsonObject?.let { r -> columns.map { k -> r.getValue(k).jsonPrimitive.let { p -> if (p.isString) p.content else p.content.toLong() } } }
      assertEquals("clip ${c.num("id")}", want, row?.toList())
    }
  }

  @Test fun noCodeOrSecretEverCrosses() {
    val served = f.getValue("clips").jsonArray.mapNotNull { c ->
      val o = c.jsonObject
      ClipLinks.pinnedRow(o.num("id")!!, o.str("kind")!!, o.str("text"), true, 1L, o.str("source"))?.get(1) as String?
    }
    for (code in f.getValue("oneTimeCodes").jsonArray.map { it.jsonPrimitive.content }) assertTrue(code, served.none { it.trim('‏', ' ') == code })
    for (secret in f.getValue("secrets").jsonArray.map { it.jsonPrimitive.content }) assertTrue(secret, served.none { it.contains(secret) })
  }
}
