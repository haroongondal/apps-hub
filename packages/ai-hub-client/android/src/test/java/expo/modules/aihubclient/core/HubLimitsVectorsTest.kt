package expo.modules.aihubclient.core

import java.io.File
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.long
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

// 300 requests the TypeScript builders made (client-sm.test.ts writes and checks fixtures/request-vectors.json): the native
// side accepts every one with the version the builder chose, and asks for exactly that hub, no newer and no older.
class HubLimitsVectorsTest {
  private val rows = Json.parseToJsonElement(File("../fixtures/request-vectors.json").readText()).jsonObject["requests"]!!.jsonArray

  @Test fun everyBuiltRequestPassesTheNativeCheckAtTheVersionTheBuilderChose() {
    assertEquals(300, rows.size)
    val versions = mutableSetOf<Int>()
    for (row in rows.map { it.jsonObject }) {
      val json = row["json"]!!.jsonPrimitive.content
      val attachment = row["attachment"]!!.let { if (it is JsonNull) null else it.jsonPrimitive.long }
      val want = Checked(row["requestId"]!!.jsonPrimitive.content, row["apiVersion"]!!.jsonPrimitive.int, row["job"]!!.jsonPrimitive.content)
      assertEquals(json, want, HubLimits.check(json, attachment))
      versions += want.apiVersion
      for (hub in 1..3) {
        try {
          HubLimits.requireHub(hub, want)
          assertTrue("a version $hub hub was asked for $json", hub >= want.apiVersion)
        } catch (e: AiHubException) {
          assertEquals(Kinds.VERSION, e.kind)
          assertTrue("a version $hub hub was refused $json", hub < want.apiVersion)
        }
      }
    }
    assertEquals(setOf(1, 2, 3), versions)
  }

  @Test fun anAttachmentOnTheWrongJobIsRefusedForEveryBuiltRequest() {
    for (row in rows.map { it.jsonObject }) {
      val json = row["json"]!!.jsonPrimitive.content
      val wrong = if (row["attachment"] is JsonNull) 1_000L else null
      try {
        HubLimits.check(json, wrong)
        fail("accepted $json with attachment $wrong")
      } catch (e: AiHubException) {
        assertEquals(Kinds.INVALID, e.kind)
      }
    }
  }
}
