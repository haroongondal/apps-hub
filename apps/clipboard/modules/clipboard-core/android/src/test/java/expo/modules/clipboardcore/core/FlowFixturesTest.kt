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
import org.junit.Assert.assertThrows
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

class PinnedPageTest {
  private fun clip(id: Long, text: String) = ClipLinks.StoredPin(id, "text", text, true, id, null, label = null)

  // A stand-in for the SQL: pinned text rows with id > since, oldest first, at most limit.
  private fun table(rows: List<ClipLinks.StoredPin>, reads: MutableList<Long> = mutableListOf()): (Long, Int) -> List<ClipLinks.StoredPin> =
    { since, limit -> reads += since; rows.filter { it.id > since }.take(limit) }

  @Test fun aPageTheCodeFilterEmptiesReadsOnInsteadOfLookingLikeTheEnd() {
    val codes = (1L..200L).map { clip(it, "%06d".format(it)) }
    val later = listOf(clip(201, "Gate code is on the fridge"), clip(202, "Locker 14"))
    val reads = mutableListOf<Long>()
    val page = ClipLinks.pinnedPage(0, emptyList(), table(codes + later, reads))
    assertEquals(listOf(201L, 202L), page.map { it[0] })
    assertEquals(listOf(0L, 200L), reads)
  }

  @Test fun theEndIsEmptyAndAPartlyFilteredPageIsServedAsIs() {
    assertTrue(ClipLinks.pinnedPage(0, emptyList(), table(emptyList())).isEmpty())
    val codes = (1L..30L).map { clip(it, "%06d".format(it)) }
    assertTrue("a short page that filters to nothing is the real end", ClipLinks.pinnedPage(0, emptyList(), table(codes)).isEmpty())
    val mixed = listOf(clip(1, "482913"), clip(2, "Wi-Fi password is on the router"))
    assertEquals(listOf(2L), ClipLinks.pinnedPage(0, emptyList(), table(mixed)).map { it[0] })
  }

  @Test fun pastTheReadBoundItFailsRatherThanServingAFalseEnd() {
    val codes = (1L..(ClipLinks.PINNED_MAX_ROWS * ClipLinks.PINNED_MAX_READS + 10L)).map { clip(it, "%06d".format(it)) }
    val reads = mutableListOf<Long>()
    assertThrows(IllegalStateException::class.java) { ClipLinks.pinnedPage(0, emptyList(), table(codes, reads)) }
    assertEquals(ClipLinks.PINNED_MAX_READS, reads.size)
  }
}
