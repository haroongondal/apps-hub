package expo.modules.strongroomvault.core

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Test

/**
 * The extension's entry-shape-vectors.test.ts writes and checks this same file: 2,000 entry texts and 500 header texts in the
 * shapes older and newer builds write (a login with no code, a pass with no date, a header with no account key, a later
 * build's keys and types, keys in any order, broken values), each with what the extension keeps of it, written back. The
 * phone must keep, write back or refuse every row the same way, or a record one side opens would be lost on the other.
 */
class EntryShapeVectorsTest {
  private val file = Json.parseToJsonElement(javaClass.classLoader!!.getResource("entry-shape-vectors.json")!!.readText()).jsonObject

  private fun rows(name: String) = file[name]!!.jsonArray.map { it.jsonArray }.map { row ->
    row[0].jsonPrimitive.content to (if (row[1] is JsonNull) null else row[1].jsonPrimitive.content)
  }

  @Test fun everyEntryShapeIsKeptWrittenBackOrRefusedAsTheExtensionDoes() {
    val rows = rows("entries")
    assertEquals(2000, rows.size)
    val wrong = rows.filter { (text, kept) -> EntryJson.decode(text)?.let(EntryJson::encode) != kept }
    assertEquals(wrong.take(5).joinToString("\n") { (t, k) -> "$t\n  extension: $k\n  phone:     ${EntryJson.decode(t)?.let(EntryJson::encode)}" }, 0, wrong.size)
  }

  @Test fun everyHeaderShapeIsKeptWrittenBackOrRefusedAsTheExtensionDoes() {
    val rows = rows("headers")
    assertEquals(500, rows.size)
    val wrong = rows.filter { (text, kept) -> Header.fromJson(text)?.toJson() != kept }
    assertEquals(wrong.take(5).joinToString("\n") { (t, k) -> "$t\n  extension: $k\n  phone:     ${Header.fromJson(t)?.toJson()}" }, 0, wrong.size)
  }
}
