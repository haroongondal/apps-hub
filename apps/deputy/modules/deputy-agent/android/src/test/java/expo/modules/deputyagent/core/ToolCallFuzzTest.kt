package expo.modules.deputyagent.core

import java.util.Random
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

// Fuzzing the model's tool calls with fixed seeds: whole replies mutated byte by byte, and calls generated with every tool
// name and odd arguments. A reply is read or refused with ProviderError; a call becomes a Call (Invalid when its arguments
// are wrong), never an exception that would end the run, and what it carries keeps the tools' ranges.
class ToolCallFuzzTest {
  private val names = listOf("open_app", "open_link", "tap", "tap_at", "long_press", "type_text", "scroll", "swipe", "press", "wait", "look",
    "phone_info", "find_contact", "open_settings", "set_alarm", "set_timer", "make_video", "open_chat", "ask_user", "finish", "nope", "", "Finish")
  private val keys = listOf("name", "url", "index", "x", "y", "text", "press_enter", "irreversible", "direction", "button", "seconds", "page",
    "hour", "minute", "label", "photos", "seconds_each", "app", "phone", "question", "options", "status", "summary", "memo")

  private fun value(r: Random, depth: Int = 0): JsonElement = when (r.nextInt(if (depth > 1) 7 else 9)) {
    0 -> JsonNull
    1 -> JsonPrimitive(listOf(0, -1, 1, 3, 5, 6, 23, 24, 59, 60, 86_401, Int.MAX_VALUE, Int.MIN_VALUE)[r.nextInt(13)])
    2 -> JsonPrimitive(listOf(1.5, -0.0, 1e300, 2.0)[r.nextInt(4)])
    3 -> JsonPrimitive(r.nextBoolean())
    4 -> JsonPrimitive(listOf("", " ", "up", "DOWN", "back", "wifi", "done", "failed", "whatsapp", "sms", "+92 300 1234567", "12", "3", "null",
      "Chrome (com.android.chrome)", "https://example.com", "ميزانية", "😀", "\u0000", "x".repeat(5000), "\ud83d", "20230604_082213.jpg")[r.nextInt(22)])
    5 -> JsonPrimitive("(" + "a.".repeat(r.nextInt(400)) + "a" + if (r.nextBoolean()) ")" else "")
    6 -> JsonPrimitive(r.nextInt(100).toString())
    7 -> JsonArray(List(r.nextInt(40)) { value(r, depth + 1) })
    else -> JsonObject(List(r.nextInt(4)) { keys[r.nextInt(keys.size)] to value(r, depth + 1) }.toMap())
  }

  private fun args(r: Random) = JsonObject(List(r.nextInt(7)) { keys[r.nextInt(keys.size)] to value(r) }.toMap())

  private fun check(call: Call, label: String) {
    when (call) {
      is Call.Invalid -> assertTrue(label, call.error.isNotBlank())
      is Call.Ask -> {
        assertTrue(label, call.options.size <= 3)
        assertTrue("$label: an option the owner can't read: ${call.options}", call.options.all { it.isNotBlank() && it != "null" })
      }
      is Call.FindContact -> assertTrue(label, call.name.isNotBlank())
      is Call.Act -> when (val a = call.action) {
        is Action.Wait -> assertTrue(label, a.seconds in 1..5)
        is Action.SetTimer -> assertTrue(label, a.seconds in 1..86_400)
        is Action.SetAlarm -> assertTrue(label, a.hour in 0..23 && a.minute in 0..59)
        is Action.MakeVideo -> assertTrue(label, a.photos.size in 1..Slideshow.MAX_PHOTOS && a.photos.all { it.isNotBlank() } && a.secondsEach in 1..10)
        is Action.OpenSettings -> assertTrue(label, a.page in Tools.PAGES)
        is Action.OpenLink -> if (a.url.startsWith("whatsapp://") || a.url.startsWith("smsto:")) {
          // open_chat: digits only in the number, the text encoded, so the link can't carry another parameter
          assertTrue(label, Regex("""whatsapp://send\?phone=\d{6,}&text=[^&\s]*|smsto:\+?\d{6,}\?body=[^&\s]*""").matches(a.url))
        }
        else -> Unit
      }
      else -> Unit
    }
  }

  @Test
  fun everyGeneratedToolCallBecomesACallWithinTheToolsRanges() {
    val r = Random(0xde9L)
    var invalid = 0
    repeat(20_000) { k ->
      val call = ToolCall("c$k", names[r.nextInt(names.size)], args(r))
      val label = "#$k ${call.name} ${call.args.toString().take(300)}"
      val parsed = try {
        Tools.parse(call)
      } catch (t: Throwable) {
        fail("$label: threw $t"); return@repeat
      }
      if (parsed is Call.Invalid) invalid++
      check(parsed, label)
    }
    assertTrue("every call was invalid", invalid < 20_000)
  }

  private val replies = listOf(
    """{"choices":[{"message":{"role":"assistant","content":null,"tool_calls":[{"id":"c1","type":"function","function":{"name":"tap","arguments":"{\"index\":3,\"irreversible\":false,\"memo\":\"m\"}"}}]}}],"usage":{"prompt_tokens":10,"completion_tokens":2,"total_tokens":20}}""",
    """{"choices":[{"message":{"role":"assistant","tool_calls":[{"id":"c2","function":{"name":"intent=functions.ask_user","arguments":{"question":"Which?","options":["A","B",null,""," "]}},"extra_content":{"google":{"thought_signature":"s"}}}]}}]}""",
    """{"choices":[{"message":{"role":"assistant","content":"ok","tool_calls":[{"id":"c3","function":{"name":"open_chat","arguments":"{\"app\":\"sms\",\"phone\":\"+92 300 1234567\",\"text\":\"hi & bye\"}"}}]}}],"usage":{"prompt_tokens":-5}}""",
  )
  private val pieces = listOf("{", "}", "[", "]", "\"", ",", ":", "\\", "null", "true", "-1", "1e999", "\"tap\"", "\"finish\"", "\"index\"", "😀", "\\u0000")

  @Test
  fun aMutatedModelReplyIsReadOrRefusedAndItsCallsParse() {
    val r = Random(0x7a1L)
    var read = 0
    repeat(8_000) { k ->
      var body = replies[r.nextInt(replies.size)]
      repeat(r.nextInt(4)) {
        val i = r.nextInt(body.length + 1)
        body = when (r.nextInt(4)) {
          0 -> body.substring(0, i) + body.substring(minOf(body.length, i + 1 + r.nextInt(8)))
          1 -> body.substring(0, i) + pieces[r.nextInt(pieces.size)] + body.substring(i)
          2 -> body.substring(0, i) + r.nextInt(0x3000).toChar() + body.substring(minOf(body.length, i + 1))
          else -> body.substring(0, i) + replies[r.nextInt(replies.size)].substring(r.nextInt(50))
        }
      }
      val label = "#$k ${body.take(300)}"
      val turn = try {
        ProviderJson.parse(body, "x".repeat(400))
      } catch (e: ProviderError) {
        assertEquals(label, ProviderError.Kind.SERVER, e.kind)
        null
      } catch (t: Throwable) {
        fail("$label: threw $t"); null
      } ?: return@repeat
      read++
      assertTrue(label, turn.usage.inputTokens >= 0 && turn.usage.cachedTokens >= 0 && turn.usage.outputTokens >= 0)
      assertTrue(label, turn.raw.json.keys.all { it in setOf("role", "content", "tool_calls", "reasoning_details") })
      for (c in turn.toolCalls) {
        val parsed = try { Tools.parse(c) } catch (t: Throwable) { fail("$label: Tools.parse threw $t"); return@repeat }
        check(parsed, label)
      }
    }
    assertTrue("only $read read", read > 1_000)
  }
}
