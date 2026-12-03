package expo.modules.strongroomvault.core

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Test

/** The extension's json-vectors.test.ts reads this same file, so both readers take or refuse exactly the same header and entry JSON. */
class JsonVectorsTest {
  private val root = Json.parseToJsonElement(javaClass.classLoader!!.getResource("json-vectors.json")!!.readText()).jsonObject

  private fun rows(key: String) = root[key]!!.jsonArray.map { it.jsonObject }.map { o ->
    Triple(o["why"]!!.jsonPrimitive.content, o["text"]!!.jsonPrimitive.content, o["ok"]!!.jsonPrimitive.boolean)
  }

  @Test fun headerJsonIsStrictAndTheSameAsTheExtension() {
    for ((why, text, ok) in rows("header")) assertEquals(why, ok, Header.fromJson(text) != null)
  }

  @Test fun entryJsonIsStrictAndTheSameAsTheExtension() {
    for ((why, text, ok) in rows("entry")) assertEquals(why, ok, EntryJson.decode(text) != null)
  }
}
