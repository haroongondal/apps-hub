package expo.modules.deputyagent.android

import android.content.Context
import android.content.SharedPreferences
import expo.modules.deputyagent.core.BrokerStore
import expo.modules.deputyagent.core.DefaultTrust
import expo.modules.deputyagent.core.Draft
import expo.modules.deputyagent.core.SavedTask
import expo.modules.deputyagent.core.SpeechLanguage
import expo.modules.deputyagent.core.Settings
import expo.modules.deputyagent.core.TrustLevel
import expo.modules.deputyagent.core.TrustTable
import java.io.File
import java.util.UUID

/** SPEC §12: the owner's settings, trust choices and saved tasks. Every write returns copy for the screen, or null once saved. */
object OwnerStore {
  private fun prefs(c: Context) = c.getSharedPreferences("deputy-settings", Context.MODE_PRIVATE)
  private fun trustPrefs(c: Context) = c.getSharedPreferences("deputy-trust", Context.MODE_PRIVATE)
  private fun linkPrefs(c: Context) = c.getSharedPreferences("deputy-links", Context.MODE_PRIVATE)

  // Held here because SharedPreferences keeps its listeners weakly.
  private var widgetWatch: SharedPreferences.OnSharedPreferenceChangeListener? = null

  /** Saved tasks, drafts and repeating tasks are what the widget lists; every write to them, from any screen, redraws it. */
  fun watch(c: Context) {
    if (widgetWatch != null) return
    widgetWatch = SharedPreferences.OnSharedPreferenceChangeListener { _, key -> if (key == "tasks" || key == "drafts" || key == "schedules") DeputyWidget.refresh(c) }
      .also(prefs(c)::registerOnSharedPreferenceChangeListener)
  }

  // Read per node while observing, so kept in memory; setTrust replaces it, and a run sees the change at its next step.
  @Volatile private var trustCache: TrustTable? = null

  fun settings(c: Context): Settings = prefs(c).getString("settings", null)?.let(Settings::fromJson) ?: Settings()

  fun saveSettings(c: Context, input: Map<String, Any?>): String? {
    val next = try { Settings.fromMap(input) } catch (e: IllegalArgumentException) { return e.message }
    prefs(c).edit().putString("settings", next.toJson(System.currentTimeMillis())).apply()
    return null
  }

  /** Kept beside the other owner settings, outside the `settings` JSON; English until the owner picks another. */
  fun speechLanguage(c: Context): SpeechLanguage = SpeechLanguage.fromId(prefs(c).getString("speechLanguage", null))

  fun setSpeechLanguage(c: Context, id: String) {
    prefs(c).edit().putString("speechLanguage", SpeechLanguage.fromId(id).id).apply()
  }

  fun trust(c: Context): TrustTable = trustCache ?: TrustTable(
    c.packageName,
    trustPrefs(c).all.mapNotNull { (pkg, v) -> TrustLevel.entries.firstOrNull { it.name == v }?.let { pkg to it } }.toMap(),
  ).also { trustCache = it }

  fun apps(c: Context): List<Map<String, Any>> {
    val t = trust(c)
    return launcherApps(c).filter { it.first != c.packageName }.sortedBy { it.second.lowercase() }.map { (pkg, label) ->
      mapOf(
        "pkg" to pkg, "label" to label, "trust" to t.level(pkg).name.lowercase(), "financial" to t.financial(pkg),
        "defaultTrust" to DefaultTrust.level(pkg, c.packageName).name.lowercase(),
      )
    }
  }

  @Synchronized
  fun setTrust(c: Context, pkg: String, level: String, typed: String?): String? {
    val label = launcherApps(c).firstOrNull { it.first == pkg }?.second ?: return "That app isn't installed any more."
    val lvl = TrustLevel.entries.firstOrNull { it.name.equals(level, ignoreCase = true) } ?: return "Choose blocked, read-only or standard."
    val next = try { trust(c).set(pkg, lvl, label, typed) } catch (e: IllegalArgumentException) { return e.message }
    val edit = trustPrefs(c).edit().clear()
    next.forEach { (p, l) -> edit.putString(p, l.name) }
    edit.apply()
    trustCache = TrustTable(c.packageName, next)
    return null
  }

  fun tasks(c: Context): List<SavedTask> = prefs(c).getString("tasks", null)?.let(SavedTask::fromJson).orEmpty()

  fun saveTask(c: Context, input: Map<String, Any?>): Map<String, String?> {
    val t = try {
      SavedTask(
        (input["id"] as? String) ?: UUID.randomUUID().toString().take(8),
        (input["name"] as? String).orEmpty().trim(),
        (input["task"] as? String).orEmpty().trim(),
        (input["apps"] as? List<*>).orEmpty().filterIsInstance<String>().distinct(),
      )
    } catch (e: IllegalArgumentException) {
      return mapOf("id" to null, "error" to e.message)
    }
    val list = tasks(c)
    writeTasks(c, if (list.any { it.id == t.id }) list.map { if (it.id == t.id) t else it } else list + t)
    return mapOf("id" to t.id, "error" to null)
  }

  /** Adds the saved tasks of an import the owner confirmed; their ids are new, so nothing here is overwritten. */
  @Synchronized
  fun addImportedTasks(c: Context, added: List<SavedTask>) {
    if (added.isEmpty()) return
    val have = tasks(c)
    val fresh = added.filter { a -> have.none { it.task.trim() == a.task.trim() } }
    writeTasks(c, have + fresh.map { SavedTask(UUID.randomUUID().toString().take(8), it.name, it.task, it.apps) })
  }

  fun deleteTask(c: Context, id: String) = writeTasks(c, tasks(c).filter { it.id != id })

  fun toMap(t: SavedTask): Map<String, Any> = mapOf("id" to t.id, "name" to t.name, "task" to t.task, "apps" to t.apps)

  private fun writeTasks(c: Context, tasks: List<SavedTask>) = prefs(c).edit().putString("tasks", SavedTask.toJson(tasks)).apply()

  fun drafts(c: Context): List<Draft> = prefs(c).getString("drafts", null)?.let(Draft::fromJson).orEmpty()

  fun draftFrom(input: Map<String, Any?>): Draft = Draft.of(
    (input["id"] as? String) ?: UUID.randomUUID().toString().take(8),
    (input["instruction"] as? String).orEmpty(),
    (input["text"] as? String).orEmpty(),
    input["subject"] as? String,
    System.currentTimeMillis(),
    input["source"] as? String,
    (input["apps"] as? List<*>).orEmpty().mapNotNull { (it as? Map<*, *>)?.get("pkg") as? String },
  )

  @Synchronized
  fun saveDraft(c: Context, input: Map<String, Any?>): Map<String, String?> {
    val d = try { draftFrom(input) } catch (e: IllegalArgumentException) { return mapOf("id" to null, "error" to e.message) }
    val list = drafts(c)
    val old = list.firstOrNull { it.id == d.id }
    if (old == null && list.size >= Draft.MAX) return mapOf("id" to null, "error" to Draft.FULL)
    val next = if (old != null) list.map { if (it.id == d.id) d.copy(createdAt = old.createdAt) else it } else list + d
    prefs(c).edit().putString("drafts", Draft.toJson(next)).apply()
    return mapOf("id" to d.id, "error" to null)
  }

  @Synchronized
  fun deleteDraft(c: Context, id: String) = prefs(c).edit().putString("drafts", Draft.toJson(drafts(c).filter { it.id != id })).apply()

  fun draftMap(c: Context, d: Draft): Map<String, Any?> = mapOf(
    "id" to d.id, "instruction" to d.instruction, "text" to d.text, "subject" to d.subject, "createdAt" to d.createdAt.toDouble(),
    "source" to d.source, "apps" to appRefs(c, d.apps),
  )

  fun appRefs(c: Context, pkgs: List<String>): List<Map<String, String>> {
    val labels = launcherApps(c).toMap()
    return pkgs.map { mapOf("pkg" to it, "label" to (labels[it] ?: it)) }
  }

  /** Written when Deputy opens or a run ends; a link query only reads it. */
  fun heartbeat(c: Context) = linkPrefs(c).edit().putLong("last_seen_at", System.currentTimeMillis()).apply()

  /** What carried the last successful step: "hub" or "own". Written only when it changes. */
  fun recordAiSource(c: Context, source: String) {
    if (aiSource(c) != source) linkPrefs(c).edit().putString("ai_source", source).apply()
  }

  fun aiSource(c: Context): String? = linkPrefs(c).getString("ai_source", null)

  fun lastSeen(c: Context): Long? = linkPrefs(c).getLong("last_seen_at", -1L).takeIf { it >= 0 }

  /** The last reading of the broker app's account page. Android's backups leave this folder out. */
  fun broker(c: Context) = BrokerStore(File(c.noBackupFilesDir, "broker-reading.json"))

  private val SHARES = listOf("waiting", "runs", "broker")

  fun linkShares(c: Context): Map<String, Boolean> = linkPrefs(c).let { p -> SHARES.associateWith { name -> p.getBoolean(name, false) } }

  fun setLinkShare(c: Context, name: String, on: Boolean) {
    require(name in SHARES) { "Unknown share $name" }
    linkPrefs(c).edit().putBoolean(name, on).apply()
  }
}
