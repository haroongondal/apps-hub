package expo.modules.strongroomvault.core

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Test

/**
 * The extension's url-match-vectors.test.ts writes and checks this same file: 2,000 seeded (saved URL, page URL) pairs with the
 * site each end reads and whether the saved login fills the page. The phone must read and match every pair the same way.
 */
class UrlMatchVectorsTest {
  private val file = Json.parseToJsonElement(javaClass.classLoader!!.getResource("url-match-vectors.json")!!.readText()).jsonObject
  private val rows = file["rows"]!!.jsonArray.map { it.jsonArray }

  // Hand-picked edges: a 253-character name fills, a 254-character one reads as no site, and bracketed hosts that are not
  // IPv6 addresses read as no site.
  private val edges = file["edges"]!!.jsonArray.map { it.jsonArray }

  private fun show(s: Site?) = s?.let { "${if (it.https) "https" else "http"} ${it.host}" }

  @Test fun everyPairReadsAndMatchesAsTheExtensionDoes() {
    assertEquals(2000, rows.size)
    assertEquals(0, disagreeing(rows).size)
  }

  @Test fun theEdgesReadAndMatchAsTheExtensionDoes() {
    assertEquals(9, edges.size)
    assertEquals(0, disagreeing(edges).size)
  }

  private fun disagreeing(rows: List<JsonArray>): List<JsonArray> {
    val wrong = rows.filter { row ->
      val saved = Matching.siteFromUrl(row[0].jsonPrimitive.content)
      val page = Matching.siteFromUrl(row[1].jsonPrimitive.content)
      val fills = if (saved != null && page != null) Matching.matches(listOf(saved), emptyList(), Requester.Web(page)) else null
      show(saved) != row[2].jsonPrimitive.contentOrNull || show(page) != row[3].jsonPrimitive.contentOrNull ||
        fills != row[4].jsonPrimitive.booleanOrNull
    }
    assertEquals("${wrong.size} disagreements: ${wrong.take(5)}", 0, wrong.size)
    return wrong
  }
}
