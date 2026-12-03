package expo.modules.deputyagent.core

import java.time.DayOfWeek
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put

/**
 * "Export my tasks" and "Import tasks": one plain JSON file of the saved tasks and repeating tasks the owner typed.
 * Only task text, chosen apps, time, days and the on/off switch; never the AI key, run history, route memory or anything a run saw.
 * The owner starts the export and picks where it is saved; nothing here runs by itself. Pure Kotlin so the JVM tests can run it.
 */
object TaskExport {
  const val FORMAT = "deputy-tasks"
  const val VERSION = 1
  const val MAX_BYTES = 1_000_000
  const val WARNING = "This file is plain text. Anyone who opens it can read your saved tasks."

  /** A repeating task as it travels: no id and no creation time, the phone makes its own. */
  data class ScheduleEntry(val name: String, val task: String, val hour: Int, val minute: Int, val days: Set<DayOfWeek>, val enabled: Boolean)

  data class Bundle(val tasks: List<SavedTask>, val schedules: List<ScheduleEntry>)

  /** What an import would add. `skipped` counts entries left out because the same text is already here (or twice in the file). */
  data class Plan(val tasks: List<SavedTask>, val schedules: List<ScheduleEntry>, val skipped: Int) {
    val isEmpty get() = tasks.isEmpty() && schedules.isEmpty()

    /** For example "3 saved tasks, 2 repeating tasks". */
    fun summary(): String = listOf(count(tasks.size, "saved task"), count(schedules.size, "repeating task")).joinToString(", ")

    private fun count(n: Int, noun: String) = "$n $noun${if (n == 1) "" else "s"}"
  }

  class Refused(message: String) : Exception(message)

  fun export(tasks: List<SavedTask>, schedules: List<ScheduleEntry>): String = buildJsonObject {
    put("format", FORMAT)
    put("version", VERSION)
    put(
      "tasks",
      JsonArray(
        tasks.map { t -> buildJsonObject { put("name", t.name); put("task", t.task); put("apps", JsonArray(t.apps.map(::JsonPrimitive))) } },
      ),
    )
    put(
      "schedules",
      JsonArray(
        schedules.map { s ->
          buildJsonObject {
            put("name", s.name); put("task", s.task); put("hour", s.hour); put("minute", s.minute)
            put("days", JsonArray(s.days.sorted().map { JsonPrimitive(it.value) })); put("enabled", s.enabled)
          }
        },
      ),
    )
  }.toString()

  /** Throws [Refused] with a sentence the owner can read for a file that is too big, not ours, newer than this app, or broken. */
  fun parse(bytes: ByteArray): Bundle {
    if (bytes.size > MAX_BYTES) throw Refused("That file is bigger than 1 MB, so it is not a Deputy tasks file. Pick the file Export my tasks saved.")
    val root = try {
      // A text editor may have saved it with a byte order mark.
      Json.parseToJsonElement(bytes.toString(Charsets.UTF_8).removePrefix("\uFEFF")).jsonObject
    } catch (e: Exception) {
      throw Refused("That file is not a Deputy tasks file. Pick the file Export my tasks saved.")
    }
    if ((root["format"] as? JsonPrimitive)?.content != FORMAT) throw Refused("That file is not a Deputy tasks file. Pick the file Export my tasks saved.")
    val version = runCatching { root["version"]!!.jsonPrimitive.int }.getOrNull()
      ?: throw Refused("That file is not a Deputy tasks file. Pick the file Export my tasks saved.")
    if (version > VERSION) throw Refused("That file was saved by a newer Deputy. Update Deputy, then import it again.")
    if (version < 1) throw Refused("That file is not a Deputy tasks file. Pick the file Export my tasks saved.")
    val tasks = try {
      (root["tasks"]?.jsonArray ?: JsonArray(emptyList())).mapNotNull { e ->
        runCatching {
          val o = e.jsonObject
          SavedTask("", text(o["name"]!!), text(o["task"]!!), o["apps"]!!.jsonArray.map { string(it) }.distinct())
        }.getOrNull()
      }
    } catch (e: Exception) {
      throw Refused("That file is damaged: its saved tasks are not a list.")
    }
    val schedules = try {
      (root["schedules"]?.jsonArray ?: JsonArray(emptyList())).mapNotNull { e ->
        runCatching {
          val o = e.jsonObject
          val s = ScheduleEntry(
            text(o["name"]!!), text(o["task"]!!),
            o["hour"]!!.jsonPrimitive.int, o["minute"]!!.jsonPrimitive.int,
            o["days"]!!.jsonArray.map { DayOfWeek.of(it.jsonPrimitive.int) }.toSet(), o["enabled"]!!.jsonPrimitive.boolean,
          )
          // Same checks as Schedule itself, so a bad entry is dropped here and not later.
          require(s.name.isNotBlank() && s.name.length <= 60 && s.task.isNotBlank() && s.hour in 0..23 && s.minute in 0..59 && s.days.isNotEmpty())
          s
        }.getOrNull()
      }
    } catch (e: Exception) {
      throw Refused("That file is damaged: its repeating tasks are not a list.")
    }
    if (tasks.isEmpty() && schedules.isEmpty()) throw Refused("That file has no tasks to add.")
    return Bundle(tasks.filter { runCatching { SavedTask("x", it.name, it.task, it.apps) }.isSuccess }, schedules)
  }

  /** The text becomes the owner's own task, so direction overrides and control characters go, as for shared text: the list shows what the model gets. */
  private fun text(e: JsonElement) = SharedText.clean(string(e))

  /** A JSON string's text; null, a number or a list is not text (so never "null" or "5"). */
  private fun string(e: JsonElement): String = e.jsonPrimitive.takeIf { it.isString }?.content ?: throw IllegalArgumentException("not text")

  private fun key(text: String) = text.trim()

  /** Drops entries whose task text is already saved (or already earlier in the file). Imported repeating tasks are always switched off. */
  fun plan(bundle: Bundle, existingTasks: List<SavedTask>, existingScheduleTasks: List<String>): Plan {
    val seenTasks = existingTasks.mapTo(HashSet()) { key(it.task) }
    val seenSchedules = existingScheduleTasks.mapTo(HashSet()) { key(it) }
    var skipped = 0
    val tasks = bundle.tasks.filter { if (seenTasks.add(key(it.task))) true else { skipped++; false } }
    val schedules = bundle.schedules.filter { if (seenSchedules.add(key(it.task))) true else { skipped++; false } }
      .map { it.copy(enabled = false) }
    return Plan(tasks, schedules, skipped)
  }
}
