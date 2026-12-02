package expo.modules.inflowcore.core

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.long
import kotlinx.serialization.json.put

/**
 * G3: an email that failed to download is not skipped at once. The cursor moves past it (the rest of the mail never waits), and its UID
 * is tried again on each of the next [MAX_RETRIES] syncs; after that it is given up and counted, so Settings can say how many emails
 * could not be read. A new mailbox (UIDVALIDITY) starts over: the cursor goes back to 0 and every email is read again anyway.
 */
object GmailRetry {
  /** Meta: every sender's pending UIDs as JSON, {"query":{"v":uidValidity,"u":{"uid":retriesUsed}}}. */
  const val META = "gmailRetry"
  /** Meta: how many emails were given up since the owner connected Gmail. */
  const val UNREADABLE = "gmailUnreadable"
  const val MAX_RETRIES = 3

  enum class Outcome { READ, DROPPED, FAILED }

  /** One sender's UIDs waiting for another try, with the retries each has used. */
  data class Pending(val validity: Long, val tries: Map<Long, Int>)

  fun parse(json: String?): Map<String, Pending> = runCatching {
    Json.parseToJsonElement(json!!).jsonObject.mapValues { (_, v) ->
      val o = v.jsonObject
      Pending(o["v"]!!.jsonPrimitive.long, (o["u"] as JsonObject).entries.associate { (uid, n) -> uid.toLong() to n.jsonPrimitive.content.toInt() })
    }
  }.getOrDefault(emptyMap())

  /** Null when nothing is pending (the meta row is then deleted). */
  fun format(all: Map<String, Pending>): String? {
    val kept = all.filterValues { it.tries.isNotEmpty() }
    if (kept.isEmpty()) return null
    return buildJsonObject {
      for ((query, p) in kept.toSortedMap()) {
        put(query, buildJsonObject { put("v", p.validity); put("u", JsonObject(p.tries.toSortedMap().entries.associate { (uid, n) -> uid.toString() to JsonPrimitive(n) })) })
      }
    }.toString()
  }

  /** The UIDs to try again in this sync, oldest first: none when the mailbox is not the one they were seen in. */
  fun due(p: Pending?, validity: Long): List<Long> = if (p != null && p.validity == validity) p.tries.keys.sorted() else emptyList()

  /**
   * After a retry pass ([retried]) or a batch of new mail ([failed] lists the UIDs that failed for the first time): the sender's pending
   * UIDs and how many were given up now. A UID read, or gone for good (expunged, too big, no text), leaves the list uncounted.
   */
  fun next(p: Pending?, validity: Long, retried: Map<Long, Outcome> = emptyMap(), failed: List<Long> = emptyList()): Pair<Pending, Int> {
    val tries = (if (p != null && p.validity == validity) p.tries else emptyMap()).toMutableMap()
    var givenUp = 0
    for ((uid, outcome) in retried) {
      val used = tries[uid] ?: continue
      when (outcome) {
        Outcome.READ, Outcome.DROPPED -> tries.remove(uid)
        Outcome.FAILED -> if (used + 1 >= MAX_RETRIES) { tries.remove(uid); givenUp++ } else tries[uid] = used + 1
      }
    }
    for (uid in failed) tries.putIfAbsent(uid, 0)
    return Pending(validity, tries) to givenUp
  }
}
