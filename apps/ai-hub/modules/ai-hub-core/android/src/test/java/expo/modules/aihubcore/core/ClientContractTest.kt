package expo.modules.aihubcore.core

import java.io.File
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

// packages/ai-hub-client builds these requests and parses these replies; if either side drifts, one of the two test suites fails.
class ClientContractTest {
  private val fixture = Json.parseToJsonElement(File("../../../../../packages/ai-hub-client/fixtures/contract.json").readText()).jsonObject
  private val requests = fixture["requests"]!!.jsonObject
  private val replies = fixture["replies"]!!.jsonObject

  // Every AiError kind reaches the app under its lowercase name; one the client has no entry for would read as a plain provider error.
  @Test fun everyErrorKindOfTheHubIsInTheClientsList() {
    val known = fixture["errors"]!!.jsonObject.keys
    for (kind in AiError.Kind.entries) assertTrue(kind.name, kind.name.lowercase() in known)
    assertTrue("dropped" in AiError.Kind.entries.map { it.name.lowercase() })
  }

  // The text is what an app built before this kind reads, so it stays word for word.
  @Test fun aRequestTheServiceCallsTooLongIsTooLargeAndIsSentOnceAndHeldAgainstNoKey() {
    for (r in fixture["rejections"]!!.jsonArray.map { it.jsonObject }) {
      val status = r["status"]!!.jsonPrimitive.int
      val body = r["body"]!!.jsonPrimitive.content
      var sent = 0
      val keys = mutableListOf<KeyEvent>()
      val provider = Provider(KeyRing(listOf("gsk_aaaa1111", "gsk_bbbb2222", "AIzacccc3333")), { _, _, _, _ -> sent++; HttpReply(status, body) }, sleep = {}, onKey = { _, e -> keys += e })
      val e = assertThrows(AiError::class.java) { provider.chat(Job.CHAT.default, listOf(Msgs.user("long")), maxTokens = 10) }
      assertEquals(body, r["error"]!!.jsonPrimitive.content, e.kind.name.lowercase())
      assertEquals("Groq ${r["text"]!!.jsonPrimitive.content}: $body", e.message)
      assertEquals(status, e.httpCode)
      assertEquals("never sent again, with no key and to no service", 1, sent)
      assertTrue(keys.isEmpty())
    }
  }

  private fun parse(name: String) = Request.parse(requests[name]!!.toString())

  @Test fun theHubAcceptsEveryRequestTheClientBuilds() {
    val chat = parse("chat")
    assertEquals(listOf(Job.CHAT, 300, "look"), listOf(chat.job, chat.maxTokens, chat.tools.single().name))
    assertEquals(listOf(Job.VISION, "image/jpeg"), parse("vision").let { listOf(it.job, it.mime) })
    assertEquals(listOf(listOf("a", "b"), null), parse("embed").let { listOf(it.texts, it.dimensions) })
    assertEquals(768, parse("embedDimensions").dimensions)
    assertEquals(listOf("note.m4a", "audio/mp4", false), parse("transcribe").let { listOf(it.fileName, it.mime, it.segments) })
    assertEquals(true, parse("transcribeSegments").segments)
    assertEquals(listOf(3, true, "ur"), parse("transcribeLanguage").let { listOf(it.apiVersion, it.segments, it.language) })
    val v3 = parse("chatV3")
    assertEquals(listOf(3, "required", "low", Service.GEMINI, true), listOf(v3.apiVersion, v3.toolChoice, v3.reasoningEffort, v3.service, v3.needsGemini))
  }

  // A client built for apiVersion 1 or 2 keeps getting the reply it was built for, even when its request carries a field it has never heard of.
  @Test fun aVersionTwoClientStillGetsExactlyTheVersionTwoReply() {
    val turn = ModelTurn(
      Msg("assistant", buildJsonObject { put("role", "assistant"); put("content", "hello") }),
      listOf(ToolCall("c1", "look", JsonObject(mapOf("q" to JsonPrimitive("a"))))),
      TokenUsage(10, 2, 5),
      "hello",
      ModelChoice(Service.GEMINI, "gemini-3.5-flash-lite"),
    )
    for (version in 1..2) {
      val old = JsonObject(requests["chat"]!!.jsonObject + mapOf("apiVersion" to JsonPrimitive(version), "toolChoice" to JsonPrimitive("required"), "service" to JsonPrimitive("groq"), "somethingNew" to JsonPrimitive(1)))
      val request = Request.parse(old.toString())
      assertEquals(listOf(null, null, 300), listOf(request.toolChoice, request.service, request.maxTokens))
      assertEquals(replies["chat"], Json.parseToJsonElement(Results.chat(turn, request.apiVersion)))
      assertEquals(Job.CHAT.default, routeFor(request, Job.entries.associateWith { it.default }).choice)
    }
  }

  @Test fun theHubWritesTheRepliesTheClientParses() {
    val turn = ModelTurn(
      Msgs.user("x"),
      listOf(ToolCall("c1", "look", JsonObject(mapOf("q" to JsonPrimitive("a"))))),
      TokenUsage(10, 2, 5),
      "hello",
      ModelChoice(Service.GEMINI, "gemini-3.5-flash-lite"),
    )
    assertEquals(replies["chat"], Json.parseToJsonElement(Results.chat(turn)))
    val signed = ModelTurn(
      Msg("assistant", replies["chatV3"]!!.jsonObject["raw"]!!.jsonObject),
      turn.toolCalls,
      turn.usage,
      "hello",
      turn.served,
    )
    assertEquals(replies["chatV3"], Json.parseToJsonElement(Results.chat(signed, 3)))
    val b64 = { b: ByteArray -> java.util.Base64.getEncoder().encodeToString(b) }
    assertEquals(replies["embed"], Json.parseToJsonElement(Results.embed(listOf(floatArrayOf(0.5f, 1f), floatArrayOf(-2f, 0.25f)), "gemini-embedding-001", b64)))
    assertEquals(replies["transcribe"], Json.parseToJsonElement(Results.transcribe(Transcript("hi"))))
    val timed = Transcript("hi there", listOf(Segment(0.5, 1.5, "hi"), Segment(1.5, 2.25, " there")))
    assertEquals(replies["transcribeSegments"], Json.parseToJsonElement(Results.transcribe(timed)))
  }
}
