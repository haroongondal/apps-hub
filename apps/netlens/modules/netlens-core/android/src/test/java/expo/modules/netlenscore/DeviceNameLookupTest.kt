package expo.modules.netlenscore

import java.io.File
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class DeviceNameLookupTest {
  private val cases = run {
    val f = File("../../../../../packages/core/fixtures/ptr-cases.json")
    assertTrue("fixture not found from ${File(".").absoluteFile}", f.isFile)
    Json.parseToJsonElement(f.readText()).jsonArray.map { it.jsonObject }
  }

  private fun bytes(hex: String) = ByteArray(hex.length / 2) { hex.substring(it * 2, it * 2 + 2).toInt(16).toByte() }
  private fun str(o: kotlinx.serialization.json.JsonElement): String? = if (o is JsonNull) null else o.jsonPrimitive.content

  @Test fun everyFixtureCaseMatchesTheTsTwin() {
    assertEquals(13, cases.size)
    for (c in cases) {
      val name = c.getValue("name").jsonPrimitive.content
      val id = c.getValue("id").jsonPrimitive.int
      assertArrayEquals(name, bytes(c.getValue("queryHex").jsonPrimitive.content), DeviceNameLookup.buildPtrQuery(c.getValue("ip").jsonPrimitive.content, id))
      val reply = str(c.getValue("replyHex"))
      val ptr = reply?.let { DeviceNameLookup.parsePtrAnswer(bytes(it), id) }
      assertEquals(name, str(c.getValue("expectPtr")), ptr)
      assertEquals(name, str(c.getValue("expectDisplay")), DeviceNameLookup.displayName(ptr))
    }
  }

  @Test fun nameFromReadsTheReplyToTheFixedQueryId() {
    val answer = cases.first { it.getValue("name").jsonPrimitive.content == "a router that knows the name" }
    // The fixture's reply carries id 0x1234; the lookup's own id is fixed, so rewrite the id bytes.
    val reply = bytes(answer.getValue("replyHex").jsonPrimitive.content).also {
      it[0] = (DeviceNameLookup.queryId() shr 8).toByte()
      it[1] = DeviceNameLookup.queryId().toByte()
    }
    assertEquals("Galaxy-A54", DeviceNameLookup.nameFrom(reply))
    assertNull(DeviceNameLookup.nameFrom(bytes(answer.getValue("replyHex").jsonPrimitive.content)))
    assertNull(DeviceNameLookup.nameFrom(null))
    assertEquals(350, DeviceNameLookup.TIMEOUT_MS)
    assertEquals(53, DeviceNameLookup.PORT)
  }
}
