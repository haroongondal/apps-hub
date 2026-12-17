package expo.modules.aihubcore.core

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.longOrNull
import kotlinx.serialization.json.put

enum class KeyStatus { OK, LIMITED, REFUSED }

// What one request showed about one key. Never holds the key, the request or the reply.
data class KeyEvent(val status: KeyStatus, val code: Int? = null, val retryAfterMs: Long? = null)

// The last result for a key, by its label ("Groq key ending 1a2b"), and when it came. `untilMs` is set only for LIMITED.
data class KeyResult(val status: KeyStatus, val atMs: Long, val untilMs: Long? = null, val code: Int? = null)

// What a screen shows for one key right now.
enum class KeyState { UNKNOWN, OK, LIMITED, LIMIT_PASSED, REFUSED }

data class KeyView(val state: KeyState, val atMs: Long = 0, val untilMs: Long? = null, val code: Int? = null)

// Counts and times only, saved per key label and per service. A label is a service plus the last four characters, so two keys that share both share a row.
data class KeyHealth(
  val keys: Map<String, KeyResult> = emptyMap(),
  val held: Map<String, Long> = emptyMap(),
) {
  fun record(label: String, event: KeyEvent, now: Long): KeyHealth {
    val until = if (event.status == KeyStatus.LIMITED) now + (event.retryAfterMs ?: Queue.DEFAULT_HOLD_MS) else null
    val next = keys + (label to KeyResult(event.status, now, until, event.code))
    return copy(keys = if (next.size <= MAX_KEYS) next else next.entries.sortedByDescending { it.value.atMs }.take(MAX_KEYS).associate { it.key to it.value })
  }

  // The service's hold from the queue (every key limited), kept so the screen can show it while the app is open.
  fun hold(service: String, untilMs: Long): KeyHealth = copy(held = held + (service to maxOf(held[service] ?: 0L, untilMs)))

  fun view(label: String, service: String, now: Long): KeyView {
    val r = keys[label] ?: return KeyView(KeyState.UNKNOWN)
    return when (r.status) {
      KeyStatus.OK -> KeyView(KeyState.OK, r.atMs)
      KeyStatus.REFUSED -> KeyView(KeyState.REFUSED, r.atMs, code = r.code)
      KeyStatus.LIMITED -> {
        // The service-wide hold can run longer than this key's own wait, so the later of the two counts.
        val until = maxOf(r.untilMs ?: 0L, held[service] ?: 0L)
        if (until > now) KeyView(KeyState.LIMITED, r.atMs, until, r.code) else KeyView(KeyState.LIMIT_PASSED, r.atMs, code = r.code)
      }
    }
  }

  fun toJson(): String = buildJsonObject {
    put("keys", buildJsonObject {
      keys.forEach { (label, r) ->
        put(label, buildJsonObject {
          put("status", r.status.name.lowercase())
          put("atMs", r.atMs)
          r.untilMs?.let { put("untilMs", it) }
          r.code?.let { put("code", it) }
        })
      }
    })
    put("held", buildJsonObject { held.forEach { (s, t) -> put(s, t) } })
  }.toString()

  companion object {
    const val MAX_KEYS = 50

    fun fromJson(text: String?): KeyHealth = try {
      val root = Json.parseToJsonElement(text ?: "").jsonObject
      val keys = root["keys"]?.jsonObject.orEmpty().mapNotNull { (label, v) -> result(v.jsonObject)?.let { label to it } }.toMap()
      val held = root["held"]?.jsonObject.orEmpty().mapNotNull { (s, v) -> (v as? JsonPrimitive)?.longOrNull?.let { s to it } }.toMap()
      KeyHealth(keys, held)
    } catch (e: Exception) {
      KeyHealth()
    }

    private fun result(o: JsonObject): KeyResult? {
      val status = KeyStatus.entries.firstOrNull { it.name.equals((o["status"] as? JsonPrimitive)?.contentOrNull, ignoreCase = true) } ?: return null
      val at = (o["atMs"] as? JsonPrimitive)?.longOrNull ?: return null
      return KeyResult(status, at, (o["untilMs"] as? JsonPrimitive)?.longOrNull, (o["code"] as? JsonPrimitive)?.intOrNull)
    }
  }
}
