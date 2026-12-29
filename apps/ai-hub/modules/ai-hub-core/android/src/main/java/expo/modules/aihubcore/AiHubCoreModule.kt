package expo.modules.aihubcore

import android.content.pm.PackageManager
import expo.modules.aihubcore.android.Heartbeat
import expo.modules.aihubcore.android.HubStore
import expo.modules.aihubcore.android.JarvisButton
import expo.modules.aihubcore.android.KeyVault
import expo.modules.aihubcore.android.OkHttpTransport
import expo.modules.aihubcore.core.ApiVersion
import expo.modules.aihubcore.core.CallLog
import expo.modules.aihubcore.core.AiError
import expo.modules.aihubcore.core.CallerPolicy
import expo.modules.aihubcore.core.Job
import expo.modules.aihubcore.core.JobCount
import expo.modules.aihubcore.core.KeyEvent
import expo.modules.aihubcore.core.KeyHealth
import expo.modules.aihubcore.core.KeyState
import expo.modules.aihubcore.core.KeyView
import expo.modules.aihubcore.core.Provider
import expo.modules.aihubcore.core.UsageDays
import expo.modules.aihubcore.core.PendingApps
import expo.modules.aihubcore.core.KeyRing
import expo.modules.aihubcore.core.Service
import expo.modules.aihubcore.core.Settings
import expo.modules.aihubcore.core.Usage
import expo.modules.aihubcore.core.labelOf
import expo.modules.aihubcore.core.serviceOf
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.util.TimeZone
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put

class AiHubCoreModule : Module() {
  private val context get() = requireNotNull(appContext.reactContext) { "React context unavailable" }
  private val vault by lazy { KeyVault.get(context) }
  private val store by lazy { HubStore.get(context) }
  private val settingsLock = Any()

  override fun definition() = ModuleDefinition {
    Name("AiHubCore")

    OnCreate { appContext.reactContext?.let { Heartbeat.beat(it, force = true) } }
    OnActivityEntersForeground { appContext.reactContext?.let { Heartbeat.beat(it, force = true) } }

    Function("apiVersion") { ApiVersion.CURRENT }

    AsyncFunction("keys") { keys() }
    AsyncFunction("addKey") { key: String -> addKey(key) }
    AsyncFunction("removeKey") { index: Int ->
      vault.remove(index)
      JarvisButton.sync(context)
    }
    AsyncFunction("clearKeys") {
      vault.clear()
      JarvisButton.sync(context)
      store.put("key_health", KeyHealth().toJson())
    }
    AsyncFunction("testKey") { index: Int -> testKey(index) }

    AsyncFunction("models") { models() }
    AsyncFunction("setModel") { job: String, service: String, model: String -> setModel(job, service, model) }

    AsyncFunction("apps") { apps() }
    AsyncFunction("setAppEnabled") { packageName: String, enabled: Boolean -> setAppEnabled(packageName, enabled) }
    AsyncFunction("removeApp") { packageName: String -> removeApp(packageName) }

    AsyncFunction("calls") { calls() }
    AsyncFunction("clearCalls") { store.put("call_log", CallLog.toJson(emptyList())) }
  }

  private fun keys(): List<Map<String, Any>> {
    val health = KeyHealth.fromJson(store.get("key_health"))
    val now = System.currentTimeMillis()
    return vault.list().mapIndexed { index, key ->
      val service = serviceOf(key)
      val label = labelOf(key)
      mapOf("index" to index, "service" to (service?.name?.lowercase() ?: ""), "label" to label, "health" to healthMap(health.view(label, service?.let(Settings::key).orEmpty(), now)))
    }
  }

  private fun healthMap(v: KeyView): Map<String, Any> = buildMap {
    put("state", v.state.name.lowercase())
    if (v.state != KeyState.UNKNOWN) put("at", v.atMs)
    v.untilMs?.let { put("until", it) }
    v.code?.let { put("code", it) }
  }

  // One 1-token chat call with this key alone; the result is saved like any other request's and returned. Never returns or logs the key.
  private fun testKey(index: Int): Map<String, Any> {
    val key = vault.list().getOrNull(index) ?: throw IllegalArgumentException("That key is gone. Refresh the list.")
    val service = serviceOf(key) ?: throw IllegalArgumentException("This key isn't a Gemini or Groq key.")
    val label = labelOf(key)
    val provider = Provider(KeyRing(listOf(key)), OkHttpTransport(), sleep = {}, onKey = { l, e -> saveKey(l, e) })
    val event = try {
      provider.probe(service, key)
    } catch (e: AiError) {
      throw IllegalArgumentException("Couldn't reach ${service.label}. Check the phone's connection and test again.")
    }
    if (event == null) throw IllegalArgumentException("${service.label} had a problem and did not say if the key works. Test again later.")
    val health = KeyHealth.fromJson(store.get("key_health"))
    return healthMap(health.view(label, Settings.key(service), System.currentTimeMillis()))
  }

  private fun saveKey(label: String, event: KeyEvent) {
    runCatching { store.update("key_health") { KeyHealth.fromJson(it).record(label, event, System.currentTimeMillis()).toJson() } }
  }

  private fun addKey(key: String) {
    val value = key.trim()
    if (serviceOf(value) == null) throw IllegalArgumentException(BAD_KEY)
    vault.add(value)
    JarvisButton.sync(context)
  }

  private fun models(): Map<String, Map<String, String>> = Settings.models(store.get("models")).entries.associate { (job, c) ->
    job.name.lowercase() to mapOf("service" to Settings.key(c.service), "model" to c.model)
  }

  private fun setModel(jobName: String, serviceName: String, model: String) {
    val job = Job.entries.firstOrNull { it.name.equals(jobName, ignoreCase = true) }
      ?: throw IllegalArgumentException("That job isn't one the hub runs.")
    val service = serviceNamed(serviceName) ?: throw IllegalArgumentException("That service isn't one the hub supports.")
    val id = model.trim()
    if (id.isEmpty()) throw IllegalArgumentException("Enter a model id.")
    if (!Settings.allowed(job, service)) {
      throw IllegalArgumentException("${service.label} can't do this job. Pick ${Service.entries.first { Settings.allowed(job, it) }.label}.")
    }
    synchronized(settingsLock) {
      val key = job.name.lowercase()
      val next = buildJsonObject {
        readObject("models").forEach { (k, v) -> if (k != key) put(k, v) }
        put(key, buildJsonObject {
          put("service", service.name.lowercase())
          put("model", id)
        })
      }
      store.put("models", next.toString())
    }
  }

  private fun apps(): List<Map<String, Any>> {
    val all = Usage.fromJson(store.get("usage"))
    val usage = all.apps
    val now = System.currentTimeMillis()
    val day = UsageDays.dayOf(now, TimeZone.getDefault().getOffset(now).toLong())
    val switches = switches()
    val pending = PendingApps.parse(store.get("pending")).associate { it.pkg to it.lastMs }
    val packages = (usage.keys + switches.keys + pending.keys).filter { it != context.packageName }.sorted()
    return packages.map { pkg ->
      val counts = usage[pkg].orEmpty().values
      mapOf(
        "packageName" to pkg,
        "label" to labelFor(pkg),
        "installed" to installed(pkg),
        "enabled" to (!CallerPolicy.isStrongroom(pkg) && switches[pkg] == true),
        "pending" to (pkg in pending && pkg !in switches),
        // When it last asked while refused (0 when never): the order of the "wants to use AI" notices.
        "pendingAt" to (pending[pkg] ?: 0L),
        "calls" to counts.sumOf { it.calls },
        "inputTokens" to counts.sumOf { it.inputTokens },
        "outputTokens" to counts.sumOf { it.outputTokens },
        "lastUsed" to (counts.maxOfOrNull { it.lastUsedMs } ?: 0L),
        "today" to period(all.today(pkg, day)),
        "last30" to period(all.last30(pkg, day)),
      )
    }
  }

  // Totals plus one entry per job; counts only.
  private fun period(byJob: Map<String, JobCount>): Map<String, Any> {
    val total = byJob.values.fold(JobCount()) { a, b -> a + b }
    return countMap(total) + ("byJob" to byJob.mapValues { (_, c) -> countMap(c) })
  }

  private fun countMap(c: JobCount): Map<String, Any> = mapOf(
    "calls" to c.calls, "inputTokens" to c.inputTokens, "outputTokens" to c.outputTokens,
    "images" to c.images, "texts" to c.texts, "audioSeconds" to c.audioSeconds,
  )

  private fun setAppEnabled(packageName: String, enabled: Boolean) {
    if (packageName.isBlank()) throw IllegalArgumentException("Pick an app first.")
    if (enabled && CallerPolicy.isStrongroom(packageName)) {
      throw IllegalArgumentException("Strongroom is never allowed. Vault data stays in Strongroom.")
    }
    synchronized(settingsLock) {
      val next = buildJsonObject {
        switches().forEach { (k, v) -> if (k != packageName) put(k, v) }
        put(packageName, enabled)
      }
      store.put("app_switches", next.toString())
    }
    store.update("pending") { PendingApps.toJson(PendingApps.remove(PendingApps.parse(it), packageName)) }
  }

  // Forgets an app that is gone from the phone. The switch goes first: an app installed later under this name then has to ask again.
  private fun removeApp(packageName: String) {
    if (installed(packageName)) throw IllegalArgumentException("This app is still on the phone. Turn its AI off instead.")
    synchronized(settingsLock) {
      store.put("app_switches", buildJsonObject { switches().forEach { (k, v) -> if (k != packageName) put(k, v) } }.toString())
    }
    store.update("pending") { PendingApps.toJson(PendingApps.remove(PendingApps.parse(it), packageName)) }
    store.update("usage") { Usage.fromJson(it).without(packageName).toJson() }
    store.update("call_log") { CallLog.toJson(CallLog.remove(CallLog.parse(it), packageName)) }
  }

  private fun calls(): List<Map<String, Any>> {
    val labels = HashMap<String, String>()
    return CallLog.parse(store.get("call_log")).map { c ->
      buildMap {
        put("packageName", c.pkg)
        put("label", labels.getOrPut(c.pkg) { labelFor(c.pkg) })
        put("job", c.job)
        put("service", c.service)
        put("time", c.timeMs)
        c.error?.let { put("error", it) }
        c.httpCode?.let { put("code", it) }
        if (c.fellBack) put("fellBack", true)
        c.detail?.let { put("detail", it) }
      }
    }
  }

  private fun switches(): Map<String, Boolean> =
    readObject("app_switches").mapNotNull { (pkg, v) -> runCatching { pkg to v.jsonPrimitive.boolean }.getOrNull() }.toMap()

  private fun readObject(name: String): JsonObject =
    runCatching { Json.parseToJsonElement(store.get(name) ?: "").jsonObject }.getOrDefault(JsonObject(emptyMap()))

  private fun labelFor(pkg: String): String = try {
    val pm = context.packageManager
    pm.getApplicationLabel(pm.getApplicationInfo(pkg, 0)).toString()
  } catch (e: PackageManager.NameNotFoundException) {
    pkg
  }

  private fun installed(pkg: String): Boolean = try {
    context.packageManager.getApplicationInfo(pkg, 0)
    true
  } catch (e: PackageManager.NameNotFoundException) {
    false
  }

  private fun serviceNamed(name: String): Service? = Service.entries.firstOrNull { it.name.equals(name, ignoreCase = true) }

  private companion object {
    const val BAD_KEY = "This doesn't look like a Gemini key (AIza… or AQ.…) or a Groq key (gsk_…)."
  }
}
