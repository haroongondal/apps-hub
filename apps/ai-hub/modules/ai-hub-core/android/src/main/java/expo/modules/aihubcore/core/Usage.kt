package expo.modules.aihubcore.core

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.long
import kotlinx.serialization.json.put

data class UsageCount(
  val calls: Long = 0,
  val inputTokens: Long = 0,
  val outputTokens: Long = 0,
  val lastUsedMs: Long = 0,
)

// What one app asked of one job on one day. Counts only: images sent, texts embedded and seconds of audio the reply timed.
data class JobCount(
  val calls: Long = 0,
  val inputTokens: Long = 0,
  val outputTokens: Long = 0,
  val images: Long = 0,
  val texts: Long = 0,
  val audioSeconds: Long = 0,
) {
  operator fun plus(o: JobCount) = JobCount(
    calls + o.calls, inputTokens + o.inputTokens, outputTokens + o.outputTokens, images + o.images, texts + o.texts, audioSeconds + o.audioSeconds,
  )
}

object UsageDays {
  const val KEPT = 30
  private const val DAY_MS = 86_400_000L

  // The phone's local day number; `offsetMs` is the time zone's offset at `now`.
  fun dayOf(now: Long, offsetMs: Long): Long = Math.floorDiv(now + offsetMs, DAY_MS)
}

// Counts only: request and reply text is never stored. `days` is app -> local day number -> job -> counts, the last 30 days.
data class Usage(
  val apps: Map<String, Map<String, UsageCount>> = emptyMap(),
  val days: Map<String, Map<Long, Map<String, JobCount>>> = emptyMap(),
) {
  fun record(pkg: String, service: String, inputTokens: Long, outputTokens: Long, now: Long): Usage {
    val byService = apps[pkg].orEmpty()
    val old = byService[service] ?: UsageCount()
    val next = UsageCount(old.calls + 1, old.inputTokens + inputTokens, old.outputTokens + outputTokens, now)
    return copy(apps = apps + (pkg to (byService + (service to next))))
  }

  // Adds `delta` to the app's job on `day` and drops every bucket older than the last 30 days, for every app.
  fun recordJob(pkg: String, job: String, day: Long, delta: JobCount): Usage {
    val oldest = day - UsageDays.KEPT + 1
    val kept = days.mapValues { (_, byDay) -> byDay.filterKeys { it >= oldest } }.filterValues { it.isNotEmpty() }
    val byDay = kept[pkg].orEmpty()
    val byJob = byDay[day].orEmpty()
    val next = byJob + (job to ((byJob[job] ?: JobCount()) + delta))
    return copy(days = kept + (pkg to (byDay + (day to next))))
  }

  fun without(pkg: String): Usage = Usage(apps - pkg, days - pkg)

  // Per job, from `firstDay` to `lastDay` inclusive.
  fun jobsBetween(pkg: String, firstDay: Long, lastDay: Long): Map<String, JobCount> {
    val out = HashMap<String, JobCount>()
    days[pkg].orEmpty().forEach { (d, byJob) ->
      if (d in firstDay..lastDay) byJob.forEach { (job, c) -> out[job] = (out[job] ?: JobCount()) + c }
    }
    return out
  }

  fun today(pkg: String, day: Long) = jobsBetween(pkg, day, day)

  fun last30(pkg: String, day: Long) = jobsBetween(pkg, day - UsageDays.KEPT + 1, day)

  fun toJson(): String = buildJsonObject {
    put("apps", buildJsonObject {
      apps.forEach { (pkg, services) ->
        put(pkg, buildJsonObject {
          services.forEach { (service, c) ->
            put(service, buildJsonObject {
              put("calls", c.calls)
              put("inputTokens", c.inputTokens)
              put("outputTokens", c.outputTokens)
              put("lastUsedMs", c.lastUsedMs)
            })
          }
        })
      }
    })
    put("days", buildJsonObject {
      days.forEach { (pkg, byDay) ->
        put(pkg, buildJsonObject {
          byDay.forEach { (day, byJob) ->
            put(day.toString(), buildJsonObject {
              byJob.forEach { (job, c) ->
                put(job, buildJsonObject {
                  put("calls", c.calls)
                  put("inputTokens", c.inputTokens)
                  put("outputTokens", c.outputTokens)
                  put("images", c.images)
                  put("texts", c.texts)
                  put("audioSeconds", c.audioSeconds)
                })
              }
            })
          }
        })
      }
    })
  }.toString()

  companion object {
    fun fromJson(text: String?): Usage = try {
      val whole = Json.parseToJsonElement(text ?: "").jsonObject
      val root = whole["apps"]?.jsonObject
      val apps = root.orEmpty().mapValues { (_, services) ->
        services.jsonObject.mapValues { (_, c) -> count(c.jsonObject) }
      }
      Usage(apps, readDays(whole))
    } catch (e: Exception) {
      Usage()
    }

    // A damaged day section only loses the day figures, never the lifetime totals.
    private fun readDays(whole: JsonObject): Map<String, Map<Long, Map<String, JobCount>>> = try {
      whole["days"]?.jsonObject.orEmpty().mapValues { (_, byDay) ->
        byDay.jsonObject.entries.associate { (d, byJob) ->
          d.toLong() to byJob.jsonObject.mapValues { (_, c) -> job(c.jsonObject) }
        }
      }
    } catch (e: Exception) {
      emptyMap()
    }

    private fun job(o: JsonObject) = JobCount(
      o.long("calls"), o.long("inputTokens"), o.long("outputTokens"), o.long("images"), o.long("texts"), o.long("audioSeconds"),
    )

    private fun count(o: JsonObject) = UsageCount(
      o.long("calls"), o.long("inputTokens"), o.long("outputTokens"), o.long("lastUsedMs"),
    )

    private fun JsonObject.long(key: String): Long = (get(key) as? JsonPrimitive)?.long ?: 0L
  }
}
