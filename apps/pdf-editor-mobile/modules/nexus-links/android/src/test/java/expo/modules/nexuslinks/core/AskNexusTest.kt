package expo.modules.nexuslinks.core

import java.io.File
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.longOrNull
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** ASK_NEXUS as the contract has it (packages/app-link-contract/fixtures/ask-nexus-extras.json). */
class AskNexusTest {
  private fun value(v: JsonElement): Any? = when {
    v is JsonObject -> v.getValue("repeat").jsonPrimitive.content.repeat(v.getValue("n").jsonPrimitive.int)
    v is JsonPrimitive && v.isString -> v.content
    else -> v.jsonPrimitive.booleanOrNull ?: v.jsonPrimitive.longOrNull
  }

  @Test fun theContractsCasesGetTheContractsVerdict() {
    val cases = Json.parseToJsonElement(File("../../../../../packages/app-link-contract/fixtures/ask-nexus-extras.json").readText()).jsonArray.map { it.jsonObject }
    assertEquals(7, cases.size)
    for (c in cases) {
      val raw = c.getValue("raw").jsonObject.mapValues { value(it.value) }
      assertEquals(c.getValue("name").jsonPrimitive.content, if (c.getValue("ok").jsonPrimitive.booleanOrNull == true) raw["question"] else null, AskNexus.question(raw))
    }
    assertNull("only spaces", AskNexus.question(mapOf("question" to " \n ")))
    assertEquals("What now?", AskNexus.question(mapOf("question" to "  What now? ")))
  }

  @Test fun aQuestionWaitsUntilItIsTakenOnceAndTheNewestWins() {
    assertNull(QuestionInbox.take())
    QuestionInbox.put("one")
    QuestionInbox.put("two")
    assertEquals("two", QuestionInbox.take())
    assertNull(QuestionInbox.take())
  }
}
