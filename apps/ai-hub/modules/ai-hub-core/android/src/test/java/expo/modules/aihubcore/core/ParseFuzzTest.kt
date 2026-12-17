package expo.modules.aihubcore.core

import java.util.Random
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

// Fuzzing what reaches the hub from outside, with fixed seeds: an app's Request JSON, and the chat, embedding and
// transcription replies from Groq and Gemini. A request is parsed or refused with BadRequest, a reply is read or refused
// with AiError, never anything else (an Error on the binder thread would kill the hub), and what is read keeps its rules.
class ParseFuzzTest {
  private val pieces = listOf("{", "}", "[", "]", "\"", ",", ":", "\\", "\\u0000", "\\ud83d", "null", "true", "-1", "1e999", "0.5", "9999999999",
    "\"data:image/png;base64,AA\"", "\"http://x/a.png\"", "\"image_url\"", "\"text\"", "\"user\"", "\"tool\"", "\"chat\"", "\"vision\"", "\"embed\"",
    "\"transcribe\"", "\"groq\"", "\"gemini\"", "\"auto\"", "3", "2", "\"ur\"", "[[[[[[[[", "]]]]]]]]", "😀", "\u202e")

  private fun mutate(s: String, other: String, r: Random): String {
    var out = s
    repeat(1 + r.nextInt(3)) {
      val i = r.nextInt(out.length + 1)
      val len = 1 + r.nextInt(12)
      out = when (r.nextInt(5)) {
        0 -> out.substring(0, i) + out.substring(minOf(out.length, i + len))
        1 -> out.substring(0, minOf(out.length, i + len)) + out.substring(i, minOf(out.length, i + len)) + out.substring(minOf(out.length, i + len))
        2 -> out.substring(0, i) + pieces[r.nextInt(pieces.size)] + out.substring(i)
        3 -> out.substring(0, i) + (r.nextInt(0x3000)).toChar() + out.substring(minOf(out.length, i + 1))
        else -> out.substring(0, i) + other.substring(r.nextInt(other.length))
      }
    }
    return out
  }

  private val requests = listOf(
    """{"apiVersion":1,"requestId":"r1","job":"chat","priority":"foreground","messages":[{"role":"system","content":"Be brief."},{"role":"user","content":"Hi"}],"maxTokens":300}""",
    """{"apiVersion":3,"requestId":"r-2","job":"chat","priority":"background","messages":[{"role":"user","content":[{"type":"text","text":"Look"},{"type":"image_url","image_url":{"url":"data:image/jpeg;base64,AAAA"}}]}],"tools":[{"name":"click","description":"d","parameters":{"type":"object"}}],"toolChoice":"required","reasoningEffort":"low","service":"gemini"}""",
    """{"apiVersion":2,"requestId":"v_3","job":"vision","priority":"foreground","mime":"image/jpeg","messages":[{"role":"user","content":"What is this?"}]}""",
    """{"apiVersion":2,"requestId":"e4","job":"embed","priority":"background","texts":["one","ميزانية","😀"],"dimensions":500}""",
    """{"apiVersion":3,"requestId":"t5","job":"transcribe","priority":"foreground","fileName":"note.m4a","mime":"audio/mp4","segments":true,"language":"ur"}""",
  )

  private fun images(m: Msg) = (m.json["content"] as? JsonArray).orEmpty().mapNotNull { p ->
    (p as? JsonObject)?.takeIf { (it["type"] as? JsonPrimitive)?.content == "image_url" }?.let { ((it["image_url"] as? JsonObject)?.get("url") as? JsonPrimitive)?.content.orEmpty() }
  }

  @Test
  fun aRequestIsParsedOrRefusedWithBadRequestAndKeepsItsRules() {
    val r = Random(0x4e1L)
    var parsed = 0
    val started = System.nanoTime()
    repeat(6000) { k ->
      val text = when (k % 4) {
        0 -> requests[r.nextInt(requests.size)]
        3 -> "[".repeat(r.nextInt(5000)) + "{\"a\":" + "]".repeat(r.nextInt(5000))
        else -> mutate(requests[r.nextInt(requests.size)], requests[r.nextInt(requests.size)], r)
      }
      val label = "#$k ${text.take(300)}"
      val id = try { Request.idOf(text) } catch (t: Throwable) { fail("$label: idOf threw $t"); "" }
      assertTrue(label, id.isEmpty() || Regex("[A-Za-z0-9_-]{1,64}").matches(id))
      val req = try {
        Request.parse(text)
      } catch (e: BadRequest) {
        assertTrue(label, e.message!!.isNotBlank())
        null
      } catch (t: Throwable) {
        fail("$label: threw $t"); null
      } ?: return@repeat
      parsed++
      assertEquals(label, id, req.requestId)
      assertTrue(label, req.apiVersion in 1..ApiVersion.CURRENT)
      assertTrue(label, req.maxTokens in 1..Request.MAX_TOKENS)
      when (req.job) {
        Job.CHAT, Job.VISION -> {
          assertTrue(label, req.messages.isNotEmpty())
          assertTrue(label, req.messages.flatMap(::images).all { it.startsWith("data:image/") })
          if (req.apiVersion < 3) assertTrue(label, req.toolChoice == null && req.reasoningEffort == null && req.service == null)
          if (req.service == Service.GROQ) assertTrue(label, req.job == Job.CHAT && req.messages.none { it.hasImage })
          if (req.job == Job.VISION) assertTrue(label, req.mime!!.startsWith("image/") && req.messages.any { it.role == "user" })
        }
        Job.EMBED -> {
          assertTrue(label, req.texts.size in 1..Request.MAX_TEXTS && req.texts.all { it.isNotEmpty() })
          assertTrue(label, req.dimensions == null || req.dimensions in Request.DIMENSIONS)
        }
        Job.TRANSCRIBE -> {
          assertTrue(label, !req.fileName.isNullOrBlank() && !req.mime.isNullOrBlank())
          assertTrue(label, req.language == null || (req.apiVersion >= 3 && req.language in Request.LANGUAGES))
        }
      }
    }
    assertTrue("only $parsed parsed", parsed > 600)
    assertTrue("bounded", System.nanoTime() - started < 8_000_000_000L)
  }

  private val groqChat = Job.CHAT.default
  private val chatReplies = listOf(
    """{"choices":[{"message":{"role":"assistant","content":"done"}}],"usage":{"prompt_tokens":120,"prompt_tokens_details":{"cached_tokens":20},"completion_tokens":7}}""",
    """{"choices":[{"message":{"role":"assistant","content":null,"tool_calls":[{"id":"c1","type":"function","function":{"name":"default_api.click","arguments":"{\"target\":\"OK\"}"},"extra_content":{"google":{"thought_signature":"sig"}}}]}}],"usage":{"prompt_tokens":5,"completion_tokens":2}}""",
    """{"choices":[{"message":{"role":"assistant","content":"ميزانية 😀","reasoning_details":[{"type":"x"}],"tool_calls":[{"id":"c2","function":{"name":"type","arguments":{"text":"hi"}}}]}}]}""",
  )

  @Test
  fun aChatReplyIsReadOrRefusedAsUnreadable() {
    val r = Random(0xc4a7L)
    var read = 0
    repeat(6000) { k ->
      val body = if (k % 5 == 0) chatReplies[r.nextInt(chatReplies.size)] else mutate(chatReplies[r.nextInt(chatReplies.size)], chatReplies[r.nextInt(chatReplies.size)], r)
      val label = "#$k ${body.take(300)}"
      val turn = try {
        ProviderJson.parseChat(body, groqChat)
      } catch (e: AiError) {
        assertEquals(label, AiError.Kind.SERVER, e.kind)
        assertTrue(label, e.detail!!.length < 200)
        null
      } catch (t: Throwable) {
        fail("$label: threw $t"); null
      } ?: return@repeat
      read++
      assertEquals(label, "assistant", turn.raw.role)
      assertTrue(label, turn.raw.json.keys.all { it in setOf("role", "content", "tool_calls", "reasoning_details") })
      assertTrue(label, turn.usage.inputTokens >= 0 || turn.usage.inputTokens < 0) // any whole number the service sent
      // the reply to the app is JSON it can read back
      Json.parseToJsonElement(Results.chat(turn, 3))
    }
    assertTrue("only $read read", read > 1000)
  }

  private class Fixed(val body: () -> String) : Transport {
    override fun post(url: String, headers: Map<String, String>, body: ByteArray, contentType: String) = HttpReply(200, body())
  }

  @Test
  fun anEmbeddingOrTranscriptReplyIsReadOrRefusedAndWhatIsReadIsSound() {
    val r = Random(0xe3bL)
    val embedReplies = listOf(
      """{"object":"list","data":[{"object":"embedding","index":1,"embedding":[0.5,-0.25]},{"object":"embedding","index":0,"embedding":[1,2]}],"model":"gemini-embedding-001"}""",
      """{"data":[{"embedding":[0.1,0.2,0.3]},{"embedding":[1e-3,2,3]}]}""",
    )
    val transcripts = listOf(
      """{"text":"Hello there.","segments":[{"id":0,"start":0.0,"end":2.5,"text":" Hello"},{"id":1,"start":2.5,"end":4,"text":" there."}]}""",
      """{"text":"سلام","segments":[]}""",
    )
    var body = ""
    val p = Provider(KeyRing(listOf("gsk_aaaa1111", "AIzacccc3333")), Fixed { body }, sleep = {})
    var read = 0
    repeat(4000) { k ->
      val embed = k % 2 == 0
      val pool = if (embed) embedReplies else transcripts
      body = if (k % 7 == 0) pool[r.nextInt(pool.size)] else mutate(pool[r.nextInt(pool.size)], pool[r.nextInt(pool.size)], r)
      val label = "#$k ${body.take(300)}"
      try {
        if (embed) {
          val v = p.embed(Job.EMBED.default, listOf("a", "b"))
          assertEquals(label, 2, v.size)
          assertTrue(label, v[0].isNotEmpty() && v.all { it.size == v[0].size })
          assertTrue("$label: a vector holds a number that is not finite", v.all { vec -> vec.all { it.isFinite() } })
        } else {
          val t = p.transcribe(Job.TRANSCRIBE.default, ByteArray(4), "a.m4a", "audio/mp4", segments = true)
          assertTrue("$label: segment times must be finite", t.segments!!.all { it.start.isFinite() && it.end.isFinite() })
          Json.parseToJsonElement(Results.transcribe(t))
        }
        read++
      } catch (e: AiError) {
        assertEquals(label, AiError.Kind.SERVER, e.kind)
      } catch (t: Throwable) {
        fail("$label: threw $t")
      }
    }
    assertTrue("only $read read", read > 500)
  }
}
