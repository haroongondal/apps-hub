package expo.modules.aihubcore.core

import java.io.ByteArrayOutputStream
import java.io.IOException
import java.io.InterruptedIOException
import java.net.SocketTimeoutException
import java.net.UnknownHostException
import java.util.UUID
import java.util.concurrent.CancellationException
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.double
import kotlinx.serialization.json.float
import kotlinx.serialization.json.int
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.longOrNull
import kotlinx.serialization.json.put

data class TokenUsage(val inputTokens: Long, val cachedTokens: Long, val outputTokens: Long)

data class Msg(val role: String, val json: JsonObject) {
  val hasImage: Boolean
    get() = (json["content"] as? JsonArray)?.any { ((it as? JsonObject)?.get("type") as? JsonPrimitive)?.contentOrNull == "image_url" } == true

  // Gemini 3 puts its thought signature in a tool call's extra_content; only Gemini can take that history back.
  val hasProviderExtras: Boolean
    get() = (json["tool_calls"] as? JsonArray)?.any { (it as? JsonObject)?.containsKey("extra_content") == true } == true
}

data class Segment(val start: Double, val end: Double, val text: String)

// `segments` is null unless the caller asked for them.
data class Transcript(val text: String, val segments: List<Segment>? = null)

data class ToolSpec(val name: String, val description: String, val parameters: JsonObject)

data class ToolCall(val id: String, val name: String, val args: JsonObject)

data class ModelTurn(val raw: Msg, val toolCalls: List<ToolCall>, val usage: TokenUsage, val text: String?, val served: ModelChoice)

object Msgs {
  fun system(text: String) = Msg("system", buildJsonObject { put("role", "system"); put("content", text) })

  fun user(text: String, jpegBase64: List<String> = emptyList()) = Msg(
    "user",
    buildJsonObject {
      put("role", "user")
      if (jpegBase64.isEmpty()) {
        put("content", text)
      } else {
        val image = { b64: String -> buildJsonObject { put("type", "image_url"); put("image_url", buildJsonObject { put("url", "data:image/jpeg;base64,$b64") }) } }
        put("content", JsonArray(listOf(buildJsonObject { put("type", "text"); put("text", text) }) + jpegBase64.map(image)))
      }
    },
  )

  fun tool(callId: String, content: String) =
    Msg("tool", buildJsonObject { put("role", "tool"); put("tool_call_id", callId); put("content", content) })
}

object ProviderJson {
  fun chatRequest(
    choice: ModelChoice,
    messages: List<Msg>,
    tools: List<ToolSpec>,
    maxTokens: Int,
    reasoningEffort: String?,
    toolChoice: String?,
  ): String = buildJsonObject {
    put("model", choice.model)
    put("messages", JsonArray(messages.map { it.json }))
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
      toolChoice?.let { put("tool_choice", it) }
    }
    // Gemini's OpenAI endpoint takes max_tokens and has no reasoning_effort.
    if (choice.service == Service.GEMINI) {
      put("max_tokens", maxTokens)
    } else {
      put("max_completion_tokens", maxTokens)
      reasoningEffort?.let { put("reasoning_effort", it) }
    }
  }.toString()

  fun parseChat(body: String, served: ModelChoice): ModelTurn = readable(served.service, body) {
    val root = Json.parseToJsonElement(body).jsonObject
    val message = root["choices"]!!.jsonArray.first().jsonObject["message"]!!.jsonObject
    val calls = (message["tool_calls"] as? JsonArray).orEmpty().map { tc ->
      val fn = tc.jsonObject["function"]!!.jsonObject
      val args = when (val a = fn["arguments"]) {
        is JsonObject -> a
        is JsonPrimitive -> runCatching { Json.parseToJsonElement(a.content).jsonObject }.getOrNull()
        else -> null
      }
      val name = fn["name"].text().substringAfterLast('.')
      ToolCall(tc.jsonObject["id"]?.jsonPrimitive?.contentOrNull.orEmpty(), name, args ?: JsonObject(emptyMap()))
    }
    val usage = root["usage"] as? JsonObject
    fun count(o: JsonObject?, k: String) = (o?.get(k) as? JsonPrimitive)?.longOrNull ?: 0
    ModelTurn(
      raw = Msg("assistant", JsonObject(message.filterKeys { it in REPLAYED })),
      toolCalls = calls,
      usage = TokenUsage(count(usage, "prompt_tokens"), count(usage?.get("prompt_tokens_details") as? JsonObject, "cached_tokens"), count(usage, "completion_tokens")),
      text = (message["content"] as? JsonPrimitive)?.contentOrNull,
      served = served,
    )
  }

  fun multipart(boundary: String, fields: Map<String, String>, fileName: String, mime: String, file: ByteArray): ByteArray {
    val out = ByteArrayOutputStream()
    fun w(s: String) = out.write(s.toByteArray())
    for ((k, v) in fields) w("--$boundary\r\nContent-Disposition: form-data; name=\"$k\"\r\n\r\n$v\r\n")
    val name = fileName.replace(Regex("[\"\\\\\r\n]"), "_")
    val type = if (MIME.matches(mime)) mime else "application/octet-stream"
    w("--$boundary\r\nContent-Disposition: form-data; name=\"file\"; filename=\"$name\"\r\nContent-Type: $type\r\n\r\n")
    out.write(file)
    w("\r\n--$boundary--\r\n")
    return out.toByteArray()
  }

  // The reply came back 2xx but did not parse, so it is logged as HTTP 200 with its shape (field names and counts, never values).
  inline fun <T> readable(service: Service, body: String, wanted: Int? = null, block: () -> T): T = try {
    block()
  } catch (e: RuntimeException) {
    throw AiError(AiError.Kind.SERVER, "${service.label} sent a reply AI hub couldn't read. Try again later.", service = service, httpCode = 200, detail = shapeOf(body, wanted))
  }

  fun shapeOf(body: String, wanted: Int? = null): String = try {
    val root = Json.parseToJsonElement(body).jsonObject
    val data = root["data"] as? JsonArray
    val first = data?.firstOrNull() as? JsonObject
    val vector = first?.get("embedding")
    "fields " + root.keys.take(6).joinToString(",").take(60) + (data?.let { ", data ${it.size}" } ?: "") + (wanted?.let { " of $it texts" } ?: "") +
      (first?.let { ", item " + it.keys.take(4).joinToString(",").take(40) } ?: "") +
      (vector?.let { ", embedding " + ((it as? JsonArray)?.let { a -> "array ${a.size}" + if ((a.firstOrNull() as? JsonPrimitive)?.isString == true) " of strings" else "" } ?: "not an array") } ?: "")
  } catch (e: Exception) {
    "not JSON, ${body.length} bytes"
  }

  private val REPLAYED = setOf("role", "content", "tool_calls", "reasoning_details")
  private val MIME = Regex("[\\w.+-]+/[\\w.+-]+")
}

// A reply's text must be a JSON string: .content would read a JSON null as the word "null". Throws, so the reply is unreadable.
private fun JsonElement?.text(): String = (this as JsonPrimitive).also { require(it.isString) }.content

// A time or a number that must be finite: 1e999 or "NaN" read as a double is not, and the reply to the app could not carry it as JSON.
private fun JsonElement?.finite(): Double = (this as JsonPrimitive).double.also { require(it.isFinite()) }

// Sleeps `ms` in steps of at most `step`, ending early once `stop` is true, so a cancelled request does not keep its queue place through a long wait.
fun pauseUnless(ms: Long, stop: () -> Boolean, step: Long = 250, sleep: (Long) -> Unit = Thread::sleep) {
  var left = ms
  while (left > 0 && !stop()) {
    val s = minOf(step, left)
    sleep(s)
    left -= s
  }
}

class Provider(
  private val ring: KeyRing,
  private val transport: Transport,
  private val sleep: (Long) -> Unit = Thread::sleep,
  // Told the result for a key by its label only ("Groq key ending 1a2b"), never the key, the request or the reply.
  private val onKey: (label: String, event: KeyEvent) -> Unit = { _, _ -> },
  // True once the caller has been answered (cancelled, or the hub is closing): nothing more is sent, so a cancelled request is never billed again.
  private val stop: () -> Boolean = { false },
  // False while a person waits for the answer: a name that can't be found, as without a network, is told at once and not after seven seconds of trying.
  private val patient: Boolean = true,
) {
  // The smallest valid call: one token of chat, to the chat model that service already uses, with only this key.
  // Returns what the call showed about the key, or null when it showed nothing (the service failed or the request was refused for another reason). Throws AiError when the service could not be reached.
  fun probe(service: Service, key: String): KeyEvent? {
    val choice = listOfNotNull(Job.CHAT.default, Job.CHAT.fallback).first { it.service == service }
    val body = ProviderJson.chatRequest(choice, listOf(Msgs.user("Hi")), emptyList(), 1, null, null).toByteArray()
    val reply = post(service, key, "chat/completions", body, JSON, Resend())
    val event = when {
      reply.code in 200..299 -> KeyEvent(KeyStatus.OK)
      isRefused(reply) -> KeyEvent(KeyStatus.REFUSED, reply.code)
      isLimited(reply) -> KeyEvent(KeyStatus.LIMITED, 429, waitFor(reply))
      // The service read the key and refused only this request, so the key itself works.
      reply.code in setOf(400, 404, 422) -> KeyEvent(KeyStatus.OK)
      else -> null
    }
    if (event != null) note(key, event)
    return event
  }

  fun chat(
    choice: ModelChoice,
    messages: List<Msg>,
    tools: List<ToolSpec> = emptyList(),
    maxTokens: Int,
    reasoningEffort: String? = null,
    toolChoice: String? = null,
    allowFallback: Boolean = true,
  ): ModelTurn {
    val fallback = if (!allowFallback || messages.any { it.hasImage }) null else fallbackFor(Job.CHAT, choice.service)
    val (served, body) = send(listOfNotNull(choice, fallback), "chat/completions", JSON) {
      ProviderJson.chatRequest(it, messages, tools, maxTokens, reasoningEffort, toolChoice).toByteArray()
    }
    return ProviderJson.parseChat(body, served)
  }

  fun embed(choice: ModelChoice, texts: List<String>, dimensions: Int? = null): List<FloatArray> {
    val request = buildJsonObject {
      put("model", choice.model)
      put("input", JsonArray(texts.map(::JsonPrimitive)))
      dimensions?.let { put("dimensions", it) }
    }.toString().toByteArray()
    val (_, body) = send(listOf(choice), "embeddings", JSON) { request }
    return ProviderJson.readable(choice.service, body, texts.size) {
      val items = Json.parseToJsonElement(body).jsonObject["data"]!!.jsonArray.map { it.jsonObject }
      require(items.size == texts.size)
      // Gemini's OpenAI endpoint may leave `index` out; then the items are in input order already.
      val indexes = items.map { (it["index"] as? JsonPrimitive)?.intOrNull }
      val data = if (indexes.all { it != null }) items.sortedBy { (it["index"] as JsonPrimitive).int } else items
      // The reply to the app names one size for every vector, so an empty or uneven one is unreadable, not a result,
      // and so is a number past float range or NaN, which would poison every similarity the app works out.
      data.map { d -> d["embedding"]!!.jsonArray.map { it.jsonPrimitive.float }.toFloatArray() }
        .also { v -> require(v[0].isNotEmpty() && v.all { it.size == v[0].size && it.all(Float::isFinite) }) }
    }
  }

  // `language` goes to Whisper as its own form field only when the caller set one; otherwise the service detects it, as before.
  fun transcribe(choice: ModelChoice, audio: ByteArray, fileName: String, mime: String, segments: Boolean = false, language: String? = null): Transcript {
    val boundary = "aihub-${UUID.randomUUID()}"
    val fields = buildMap {
      put("model", choice.model)
      if (segments) put("response_format", "verbose_json")
      if (language != null) put("language", language)
    }
    val request = ProviderJson.multipart(boundary, fields, fileName, mime, audio)
    val (_, body) = send(listOf(choice), "audio/transcriptions", "multipart/form-data; boundary=$boundary") { request }
    return ProviderJson.readable(choice.service, body) {
      val root = Json.parseToJsonElement(body).jsonObject
      val parts = if (!segments) null else root["segments"]!!.jsonArray.map { g ->
        val o = g.jsonObject
        Segment(o["start"].finite(), o["end"].finite(), o["text"].text())
      }
      Transcript(root["text"].text(), parts)
    }
  }

  private fun send(choices: List<ModelChoice>, path: String, contentType: String, request: (ModelChoice) -> ByteArray): Pair<ModelChoice, String> {
    val usable = choices.filter { ring.keys(it.service).isNotEmpty() }
    val first = choices.first()
    if (usable.isEmpty()) throw AiError(AiError.Kind.AUTH, "No ${first.service.label} key is set. Add one in AI hub.", service = first.service)
    val names = usable.joinToString(" and ") { it.service.label }
    var waits = 0
    var refusedCode = 0
    val limited = LinkedHashSet<Service>()
    val refused = mutableSetOf<String>()
    val resend = Resend()
    while (true) {
      var wait: Long? = null
      for (choice in usable) {
        val body = request(choice)
        for (i in ring.order(choice.service)) {
          val key = ring.keys(choice.service)[i]
          if (key in refused) continue
          val reply = post(choice.service, key, path, body, contentType, resend)
          when (verdictOf(reply)) {
            Verdict.SUCCESS -> {
              note(key, KeyEvent(KeyStatus.OK))
              ring.use(choice.service, i)
              return choice to reply.body
            }
            Verdict.NEXT_KEY -> if (isLimited(reply)) {
              val w = waitFor(reply)
              note(key, KeyEvent(KeyStatus.LIMITED, reply.code, w))
              wait = minOf(wait ?: Long.MAX_VALUE, w)
              limited += choice.service
            } else {
              note(key, KeyEvent(KeyStatus.REFUSED, reply.code))
              refused += key
              refusedCode = reply.code
            }
            Verdict.STOP -> {
              ring.use(choice.service, i)
              throw stopped(choice.service, reply, choice != first)
            }
          }
        }
      }
      if (exhausted(wait != null) == Exhausted.REFUSED) {
        throw AiError(AiError.Kind.AUTH, "$names refused every key (HTTP $refusedCode). Check your $names keys in AI hub.", service = usable.last().service, httpCode = refusedCode, fellBack = usable.size > 1)
      }
      if (waits++ == MAX_RATE_WAITS) {
        throw AiError(AiError.Kind.RATE, "Every $names key is at its rate limit. Wait a minute and try again, or add another key in AI hub.", wait, usable.last().service, 429, usable.size > 1, limited = limited)
      }
      sleep(wait!!)
    }
  }

  // What a request meets after its cancel is not saved: nobody waits for it any more, so it counts nowhere.
  private fun note(key: String, event: KeyEvent) {
    if (!stop()) onKey(labelOf(key), event)
  }

  // One for the whole request, whichever keys and waits it goes through.
  private class Resend {
    var used = false
  }

  private fun post(service: Service, key: String, path: String, body: ByteArray, contentType: String, resend: Resend): HttpReply {
    val headers = mapOf("Authorization" to "Bearer $key")
    var attempt = 0
    var redone = false
    while (true) {
      if (stop()) throw CancellationException("The request was cancelled.")
      val reply = try {
        transport.post(service.baseUrl + path, headers, body, contentType)
      } catch (e: SocketTimeoutException) {
        // A read timeout means the model has the request and bills it, so it is never sent again.
        throw AiError(AiError.Kind.TIMEOUT, "${service.label} took too long to answer. Try again later.", service = service)
      } catch (e: DroppedException) {
        // No request changes anything at the service, but each one it answers is billed. So it is sent again once, and only while nothing of
        // the answer has arrived: after that the work is surely done and paid for. At worst a lost request is billed twice.
        if (e.answered || resend.used) throw lost(service)
        resend.used = true
        continue
      } catch (e: IOException) {
        if (attempt == RETRY_DELAYS.size || e.cause is InterruptedIOException || (!patient && e.cause is UnknownHostException)) {
          // After a drop the first try may be billed, so the app must not hear that the service was never reached.
          throw if (resend.used) lost(service) else AiError(AiError.Kind.OFFLINE, "AI hub couldn't reach ${service.label}. Check the phone's connection and try again.", service = service)
        }
        sleep(RETRY_DELAYS[attempt++])
        continue
      }
      if (reply.code == 400 && !redone && GROQ_MALFORMED_OUTPUT.containsMatchIn(reply.body)) {
        redone = true
        continue
      }
      return reply
    }
  }

  private fun lost(service: Service) =
    AiError(AiError.Kind.DROPPED, "The connection to ${service.label} was lost before the whole answer came. Check the phone's connection and try again.", service = service)

  private fun stopped(service: Service, r: HttpReply, fellBack: Boolean): AiError = when {
    r.code in GATEWAY_TIMEOUTS -> AiError(AiError.Kind.TIMEOUT, "${service.label} took too long to answer. Try again later.", service = service, httpCode = r.code, fellBack = fellBack)
    r.code >= 500 -> AiError(AiError.Kind.SERVER, "${service.label} is busy or failing (HTTP ${r.code}). Try again later.", service = service, httpCode = r.code, fellBack = fellBack)
    // Longest key first: a key that starts with a shorter one (a truncated paste kept beside the full key) would otherwise keep its tail.
    // Nexus reads "rejected the request (HTTP 413)" from an older hub, so these words stay as they are.
    else -> AiError(
      if (tooLong(r)) AiError.Kind.TOO_LARGE else AiError.Kind.BAD_REQUEST,
      "${service.label} rejected the request (HTTP ${r.code}): " + ring.all.sortedByDescending { it.length }.fold(r.body) { b, k -> b.replace(k, "[key]") }.take(2_000),
      service = service,
      httpCode = r.code,
      fellBack = fellBack,
    )
  }

  // Groq answers 413 over a key's tokens per minute and a 400 with its own code over the model's context length.
  private fun tooLong(r: HttpReply) = r.code == 413 || (r.code == 400 && CONTEXT_LENGTH.containsMatchIn(r.body))

  private fun waitFor(r: HttpReply): Long =
    (r.retryAfterMs ?: RETRY_DELAY.find(r.body)?.groupValues?.get(1)?.toDouble()?.let { (it * 1_000).toLong() } ?: RATE_WAIT_MS).coerceIn(0, MAX_WAIT_MS)

  private companion object {
    const val JSON = "application/json"
    val RETRY_DELAYS = listOf(1_000L, 2_000L, 4_000L)
    const val MAX_RATE_WAITS = 2
    const val RATE_WAIT_MS = 10_000L
    const val MAX_WAIT_MS = 60_000L
    val GATEWAY_TIMEOUTS = setOf(504, 524)
    val RETRY_DELAY = Regex(""""retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"""")
    val CONTEXT_LENGTH = Regex(""""code"\s*:\s*"context_length_exceeded"""")
    val GROQ_MALFORMED_OUTPUT = Regex("tool_use_failed|output_parse_failed")
  }
}
