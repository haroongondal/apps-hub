package expo.modules.strongroomvault.core

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class UsernamesTest {
  private val cases = Json.parseToJsonElement(javaClass.getResourceAsStream("/username-cases.json")!!.readBytes().decodeToString()).jsonObject

  private fun pairs(key: String) = cases.getValue(key).jsonArray.map { (it as JsonArray).let { p -> p[0].jsonPrimitive.content to p[1].jsonPrimitive.content } }

  @Test fun theSharedCasesMatchAsInTheExtension() {
    val same = pairs("same")
    val different = pairs("different")
    assertTrue(same.size >= 9 && different.size >= 8)
    for ((a, b) in same) assertTrue("$a / $b", Usernames.same(a, b) && Usernames.same(b, a))
    for ((a, b) in different) assertFalse("$a / $b", Usernames.same(a, b) || Usernames.same(b, a))
  }
}
