package expo.modules.strongroomvault.core

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class SignupBoxesTest {
  // signup-rules.test.ts reads these cases too, so the phone and Chrome suggest a password in the same boxes.
  @Test fun theSharedCasesPickTheSameBoxesAsTheExtension() {
    val cases = Json.parseToJsonElement(javaClass.getResourceAsStream("/signup-cases.json")!!.readBytes().decodeToString()).jsonObject.getValue("cases").jsonArray.map { it.jsonObject }
    assertTrue(cases.size >= 23)
    for (c in cases) {
      val nodes = c.getValue("boxes").jsonArray.mapIndexed { i, b ->
        val box = b.jsonObject.mapValues { it.value.jsonPrimitive.content }
        // As Chrome hands them over: the tokens as hints, no input type.
        FieldNode(i, box.getValue("autocomplete").split(" ").filter { it.isNotEmpty() }, 0, "password", null, null, null, null, null, labels = box.getValue("text"))
      }
      val form = FormDetector.detect(nodes)
      assertEquals(c.getValue("why").jsonPrimitive.content, c.getValue("new").jsonArray.map { it.jsonPrimitive.int }, listOfNotNull(form.newPassword) + form.confirm)
    }
  }
}
