package expo.modules.deputyagent.core

import java.io.IOException
import kotlinx.coroutines.delay
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.longOrNull
import kotlinx.serialization.json.put

/** `inputTokens` includes `cachedTokens`, as OpenAI-style `prompt_tokens` does. */
data class Usage(val inputTokens: Long, val cachedTokens: Long, val outputTokens: Long) {
  companion object {
    /** A count the reply leaves out is estimated at about 4 characters a token, rounded up, so leaving usage out can't skip the cost limits. */
    fun estimate(chars: Int): Long = (chars.toLong() + 3) / 4
  }
}

data class Msg(val role: String, val json: JsonObject)

data class ToolSpec(val name: String, val description: String, val parameters: JsonObject)

data class ToolCall(val id: String, val name: String, val args: JsonObject)

/** `hubModel` is the model AI hub says served the step; null when the owner's own key did. */
data class ModelTurn(val raw: Msg, val toolCalls: List<ToolCall>, val usage: Usage, val text: String?, val hubModel: String? = null)

interface LlmProvider {
  suspend fun step(history: List<Msg>, tools: List<ToolSpec>): ModelTurn
}

object Msgs {
  fun system(text: String) = Msg("system", buildJsonObject { put("role", "system"); put("content", text) })

  fun user(text: String, jpegBase64: String? = null) = Msg(
    "user",
    buildJsonObject {
      put("role", "user")
      if (jpegBase64 == null) {
        put("content", text)
      } else {
        put(
          "content",
          JsonArray(
            listOf(
              buildJsonObject { put("type", "text"); put("text", text) },
              buildJsonObject { put("type", "image_url"); put("image_url", buildJsonObject { put("url", "data:image/jpeg;base64,$jpegBase64") }) },
            ),
          ),
        )
      }
    },
  )

  fun tool(callId: String, content: String) =
    Msg("tool", buildJsonObject { put("role", "tool"); put("tool_call_id", callId); put("content", content) })
}

object ProviderJson {
  fun request(model: String, history: List<Msg>, tools: List<ToolSpec>, reasoningEffort: String?): String = buildJsonObject {
    put("model", model)
    put("messages", JsonArray(history.map { it.json }))
    if (tools.isNotEmpty()) {
      put(
        "tools",
        JsonArray(
          tools.map { t ->
            buildJsonObject {
              put("type", "function")
              put("function", buildJsonObject { put("name", t.name); put("description", t.description); put("parameters", t.parameters) })
            }
          },
        ),
      )
      // GPT-OSS answered in plain text after the owner's answers (0.2.1 phone test); Groq and Gemini both take "required".
      put("tool_choice", "required")
    }
    reasoningEffort?.let { put("reasoning_effort", it) }
  }.toString()

  /**
   * The assistant message is replayed with its standard fields only, since Groq refuses unknown ones. Gemini's thought
   * signature rides inside `tool_calls` and OpenRouter's in `reasoning_details`, so both come back untouched (SPEC §9.3).
   * `request` is the body that was sent: a count the reply leaves out is estimated from it and from the reply's message.
   */
  fun parse(body: String, request: String = ""): ModelTurn = try {
    val root = Json.parseToJsonElement(body).jsonObject
    val message = root["choices"]!!.jsonArray.first().jsonObject["message"]!!.jsonObject
    val calls = (message["tool_calls"] as? JsonArray).orEmpty().map { tc ->
      val fn = tc.jsonObject["function"]!!.jsonObject
      val args = when (val a = fn["arguments"]) {
        is JsonObject -> a
        is JsonPrimitive -> runCatching { Json.parseToJsonElement(a.content).jsonObject }.getOrNull()
        else -> null
      }
      // GPT-OSS on Groq sometimes leaks its channel syntax into the name, as "intent=functions.finish" (0.2.1 phone test).
      val name = fn["name"]!!.jsonPrimitive.content.substringAfterLast('.')
      ToolCall(tc.jsonObject["id"]?.jsonPrimitive?.contentOrNull.orEmpty(), name, args ?: JsonObject(emptyMap()))
    }
    val usage = root["usage"] as? JsonObject
    fun count(o: JsonObject?, k: String) = ((o?.get(k) as? JsonPrimitive)?.longOrNull ?: 0).coerceAtLeast(0)
    fun has(k: String) = (usage?.get(k) as? JsonPrimitive)?.longOrNull != null
    val prompt = if (has("prompt_tokens")) count(usage, "prompt_tokens") else Usage.estimate(request.length)
    // Gemini's OpenAI-compatible endpoint can leave thinking tokens out of completion_tokens but not out of total_tokens;
    // they are billed as output, so the cost limits count whichever is larger.
    val output = if (has("completion_tokens") || has("total_tokens")) maxOf(count(usage, "completion_tokens"), count(usage, "total_tokens") - prompt)
      else Usage.estimate(message.toString().length)
    ModelTurn(
      raw = Msg("assistant", JsonObject(message.filterKeys { it in REPLAYED })),
      toolCalls = calls,
      usage = Usage(prompt, count(usage?.get("prompt_tokens_details") as? JsonObject, "cached_tokens"), output),
      text = (message["content"] as? JsonPrimitive)?.contentOrNull,
    )
  } catch (e: RuntimeException) {
    throw ProviderError(ProviderError.Kind.SERVER, "The model sent a reply Deputy couldn't read.")
  }
}

private val REPLAYED = setOf("role", "content", "tool_calls", "reasoning_details")

/** `retryAfterMs` is the server's `retry-after`, sent with a 429. */
data class HttpReply(val code: Int, val body: String, val retryAfterMs: Long? = null)

class ProviderError(val kind: Kind, message: String) : Exception(message) {
  enum class Kind { AUTH, BAD_REQUEST, SERVER, OFFLINE }
}

/** SPEC §9.2 and §9.4. `post` is the transport, so request shape and retries run in JVM tests. `keys` are the owner's for this address. */
class OpenAiCompatProvider(
  private val baseUrl: String,
  private val model: String,
  private val keys: List<String>,
  private val reasoningEffort: String?,
  private val post: suspend (url: String, headers: Map<String, String>, body: String) -> HttpReply,
) : LlmProvider {
  private var current = 0 // the key in use; it changes only when that key reaches its limit

  override suspend fun step(history: List<Msg>, tools: List<ToolSpec>): ModelTurn {
    if (keys.isEmpty() || keys.any(String::isBlank)) throw ProviderError(ProviderError.Kind.AUTH, "No API key is set. Add your API key in Settings.")
    val url = baseUrl.trimEnd('/') + "/chat/completions"
    val body = ProviderJson.request(model, history, tools, reasoningEffort)
    var attempt = 0
    var limited = 0 // keys that answered 429 in a row since the last wait
    while (true) {
      val last = attempt == RETRY_DELAYS.size
      val headers = mapOf("Authorization" to "Bearer ${keys[current]}", "Content-Type" to "application/json")
      val reply = try {
        post(url, headers, body)
      } catch (e: IOException) {
        if (last) throw ProviderError(ProviderError.Kind.OFFLINE, "Deputy couldn't reach the model. Check the phone's connection and try again.")
        null
      }
      when {
        reply == null -> Unit
        reply.code in 200..299 -> return ProviderJson.parse(reply.body, body)
        reply.code == 401 || reply.code == 403 -> throw ProviderError(
          ProviderError.Kind.AUTH,
          "The model refused ${if (keys.size > 1) "API key ${current + 1} of ${keys.size}" else "the API key"} (HTTP ${reply.code}). Check your API key in Settings.",
        )
        // A key at its limit hands over to the next one at once; Deputy only waits once every key is limited.
        reply.code == 429 && ++limited < keys.size -> {
          current = (current + 1) % keys.size
          continue
        }
        reply.code == 429 && last ->
          throw ProviderError(ProviderError.Kind.SERVER, "The model's rate limit was reached (HTTP 429). Wait a minute, or check your plan's limits.")
        reply.code >= 500 && last -> throw ProviderError(ProviderError.Kind.SERVER, "The model is busy or failing (HTTP ${reply.code}). Try again later.")
        // Groq answers a tool call or reply the model wrote badly with a 400; a second try usually comes out right.
        reply.code == 429 || reply.code >= 500 || (!last && ("tool_use_failed" in reply.body || "output_parse_failed" in reply.body)) -> Unit
        else -> throw ProviderError(
          ProviderError.Kind.BAD_REQUEST,
          "The model rejected the request (HTTP ${reply.code}): " + keys.fold(reply.body) { b, k -> b.replace(k, "[key]") }.take(2_000),
        )
      }
      val hint = reply?.retryAfterMs ?: reply?.takeIf { it.code == 429 }?.let { serverDelay(it.body) }
      val wait = if (reply?.code == 429) maxOf(hint ?: 0, RATE_DELAYS[attempt]) else hint ?: RETRY_DELAYS[attempt]
      delay(wait.coerceIn(0, MAX_WAIT_MS))
      attempt++
      limited = 0
    }
  }

  private companion object {
    val RETRY_DELAYS = listOf(1_000L, 2_000L, 4_000L)
    // A per-minute quota outlasts 1+2+4 s, and Gemini's own hint ended a run in 7 s too (phone, 2026-11-05): a hint only lengthens.
    val RATE_DELAYS = listOf(10_000L, 20_000L, 30_000L)
    val RETRY_DELAY = Regex(""""retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"""")
    const val MAX_WAIT_MS = 60_000L

    fun serverDelay(body: String) = RETRY_DELAY.find(body)?.groupValues?.get(1)?.toDouble()?.let { (it * 1_000).toLong() }
  }
}
