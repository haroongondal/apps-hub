package expo.modules.deputyagent

import android.app.Activity
import android.app.NotificationManager
import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.ClipDescription
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.PersistableBundle
import android.os.PowerManager
import android.provider.Settings
import android.speech.RecognizerIntent
import expo.modules.deputyagent.android.AgentRuntime
import expo.modules.deputyagent.android.DeputyAccessibilityService
import expo.modules.deputyagent.android.RunSuggestionActivity
import expo.modules.deputyagent.android.KeyVault
import expo.modules.deputyagent.android.OwnerStore
import expo.modules.deputyagent.android.Schedules
import expo.modules.deputyagent.android.ShieldWifi
import expo.modules.deputyagent.android.StopChip
import expo.modules.deputyagent.android.TaskShortcuts
import expo.modules.deputyagent.core.Begin
import expo.modules.deputyagent.core.Draft
import expo.modules.deputyagent.core.ProposalInbox
import expo.modules.deputyagent.core.QuickDraft
import expo.modules.deputyagent.core.QuickDraftInbox
import expo.modules.deputyagent.core.SavedTask
import expo.modules.deputyagent.core.ServiceSetting
import expo.modules.deputyagent.core.SpeechLanguage
import expo.modules.deputyagent.core.SpeechOutcome
import expo.modules.deputyagent.core.SpeechResult
import expo.modules.deputyagent.core.SharedInbox
import expo.modules.deputyagent.core.TaskExport
import expo.modules.kotlin.Promise
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext

private const val NOT_CONNECTED =
  "The accessibility service isn't connected. If Setup says it is on, turn it off and on again in Accessibility settings."
private const val RUN_EVENT = "onRunEvent"
private const val SHARE_EVENT = "onShare"
private const val PROPOSAL_EVENT = "onProposal"
private const val QUICK_EVENT = "onQuickDraft"
private val WRITE_BACK = java.util.concurrent.Executors.newSingleThreadExecutor { r -> Thread(r, "deputy-writeback").apply { isDaemon = true } }
private const val SPEECH_REQUEST = 7301
private const val EXPORT_REQUEST = 7302
private const val IMPORT_REQUEST = 7303

class DeputyAgentModule : Module() {
  private val context: Context
    get() = requireNotNull(appContext.reactContext) { "React context unavailable" }

  private var pendingSpeech: Promise? = null
  private var speechLanguage: SpeechLanguage = SpeechLanguage.DEFAULT
  private var pendingFile: Promise? = null
  private var pendingFileRequest = 0

  // The file read by "Import tasks", held until the owner taps Add; nothing is added before that.
  @Volatile private var pendingImport: TaskExport.Plan? = null

  private fun startPicker(promise: Promise, request: Int, intent: Intent) {
    pendingFile?.resolve(null)
    pendingFile = promise
    pendingFileRequest = request
    try {
      appContext.throwingActivity.startActivityForResult(intent, request)
    } catch (e: ActivityNotFoundException) {
      pendingFile = null
      promise.reject("ERR_NO_FILE_PICKER", "This phone has no app to pick files. Install a file manager, then try again.", e)
    }
  }

  private fun open(intent: Intent) = context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))

  override fun definition() = ModuleDefinition {
    Name("DeputyAgent")

    Events(RUN_EVENT, SHARE_EVENT, PROPOSAL_EVENT, QUICK_EVENT)

    OnCreate {
      appContext.reactContext?.let(AgentRuntime::init)
      AgentRuntime.listener = { e -> sendEvent(RUN_EVENT, AgentRuntime.toMap(e)) }
      SharedInbox.listener = { sendEvent(SHARE_EVENT, emptyMap<String, Any>()) }
      ProposalInbox.listener = { sendEvent(PROPOSAL_EVENT, emptyMap<String, Any>()) }
      QuickDraftInbox.listener = { sendEvent(QUICK_EVENT, emptyMap<String, Any>()) }
      appContext.reactContext?.let(OwnerStore::heartbeat)
      appContext.reactContext?.let(TaskShortcuts::sync)
    }

    OnDestroy {
      AgentRuntime.listener = null
      SharedInbox.listener = null
      ProposalInbox.listener = null
      QuickDraftInbox.listener = null
    }

    Function("getServiceState") {
      val enabled = Settings.Secure.getString(context.contentResolver, Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES)
      mapOf(
        "accessibilityEnabled" to ServiceSetting.isEnabled(enabled, context.packageName, DeputyAccessibilityService::class.java.name),
        "connected" to (DeputyAccessibilityService.instance != null),
        "notificationsAllowed" to context.getSystemService(NotificationManager::class.java).areNotificationsEnabled(),
        "batteryUnrestricted" to context.getSystemService(PowerManager::class.java).isIgnoringBatteryOptimizations(context.packageName),
        "keySet" to KeyVault.has(context, OwnerStore.settings(context)),
        "contactsAllowed" to (context.checkSelfPermission(android.Manifest.permission.READ_CONTACTS) == android.content.pm.PackageManager.PERMISSION_GRANTED),
        "photosAllowed" to (context.checkSelfPermission(android.Manifest.permission.READ_MEDIA_IMAGES) == android.content.pm.PackageManager.PERMISSION_GRANTED),
        "runActive" to AgentRuntime.active,
      )
    }

    Function("openAccessibilitySettings") { open(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)) }

    Function("openAppInfo") {
      open(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${context.packageName}")))
    }

    Function("openBatterySettings") { open(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)) }

    Function("disableService") { DeputyAccessibilityService.instance?.let { it.disableSelf(); true } ?: false }

    Function("startRun") { task: String, allowedApps: List<String>? ->
      try {
        mapOf("runId" to AgentRuntime.start(context, task, SavedTask.allowList(allowedApps)), "error" to null)
      } catch (e: IllegalStateException) {
        mapOf("runId" to null, "error" to e.message)
      }
    }
    Function("stopRun") { AgentRuntime.stop() }
    Function("resolveGate") { gateId: String, approve: Boolean, text: String? -> AgentRuntime.resolveGate(context, gateId, approve, text) }
    Function("getRun") { AgentRuntime.snapshot() }
    // "This Wi-Fi isn't trusted" on the OK screen for a payment: asked only while that screen shows it, false on any failure.
    // Only the screen sees it: never the gate's decision, the run or the model's prompt.
    AsyncFunction("untrustedWifi") { -> ShieldWifi.untrusted(context) }
    Function("listRuns") { limit: Int -> AgentRuntime.history(context, limit) }
    Function("getRunLog") { runId: String -> AgentRuntime.readRun(context, runId) }
    Function("deleteRun") { runId: String -> AgentRuntime.deleteRun(context, runId) }
    Function("clearHistory") { AgentRuntime.clearHistory(context) }

    AsyncFunction("listApps") { OwnerStore.apps(context) }
    AsyncFunction("setAppTrust") { pkg: String, level: String, typed: String? -> OwnerStore.setTrust(context, pkg, level, typed) }

    Function("getSettings") { OwnerStore.settings(context).toMap(System.currentTimeMillis()) }
    Function("knownModels") {
      expo.modules.deputyagent.core.Settings.KNOWN.map {
        mapOf(
          "name" to it.name, "baseUrl" to it.baseUrl, "model" to it.model, "images" to it.images,
          "inputPerM" to it.prices.inputPerM, "cachedPerM" to it.prices.cachedPerM, "outputPerM" to it.prices.outputPerM,
        )
      }
    }
    Function("setSettings") { input: Map<String, Any?> -> OwnerStore.saveSettings(context, input) }

    Function("listSavedTasks") { OwnerStore.tasks(context).map(OwnerStore::toMap) }
    Function("saveTask") { input: Map<String, Any?> -> OwnerStore.saveTask(context, input).also { TaskShortcuts.sync(context) } }
    Function("deleteTask") { id: String ->
      OwnerStore.deleteTask(context, id)
      TaskShortcuts.disable(context, id)
    }
    // Asks the launcher to add a shortcut that opens this task as a draft; null once asked, else copy for the screen.
    Function("pinTask") { id: String -> TaskShortcuts.pin(context, id) }
    // What the tile or a pinned shortcut asked for, once. It only fills the draft screen; Start there is the owner's tap.
    Function("takeQuickDraft") {
      when (val q = QuickDraftInbox.take()) {
        null -> null
        is QuickDraft.New -> mapOf("kind" to "new")
        is QuickDraft.Task -> mapOf(
          "kind" to "task", "id" to q.task.id, "name" to q.task.name, "task" to q.task.task, "apps" to OwnerStore.appRefs(context, q.task.apps),
        )
        is QuickDraft.Deleted -> mapOf("kind" to "deleted")
        is QuickDraft.Show -> mapOf("kind" to "show", "place" to q.place.key)
      }
    }

    Function("takeSharedText") {
      SharedInbox.take()?.let { mapOf("text" to it.text, "subject" to it.subject, "cut" to it.cut) }
    }
    Function("takeProposal") {
      ProposalInbox.take()?.let {
        mapOf("id" to it.id, "instruction" to it.task, "text" to it.context, "source" to it.source, "apps" to OwnerStore.appRefs(context, it.apps))
      }
    }
    Function("settleProposal") { id: String, kept: Boolean -> ProposalInbox.settle(id, kept) }
    Function("listDrafts") { OwnerStore.drafts(context).map { OwnerStore.draftMap(context, it) } }
    Function("saveDraft") { input: Map<String, Any?> -> OwnerStore.saveDraft(context, input) }
    Function("deleteDraft") { id: String -> OwnerStore.deleteDraft(context, id) }
    Function("startDraft") { input: Map<String, Any?> ->
      val r = try {
        val draft = OwnerStore.draftFrom(input)
        val trigger = if (draft.source != null) "proposed_task" else "shared_text"
        Draft.begin(draft) { task, apps, untrusted -> AgentRuntime.start(context, task, apps, untrusted, trigger = trigger) }
          .also { begun ->
            val pid = input["proposalId"] as? String
            val ref = pid?.let(ProposalInbox::refOf)
            val caller = pid?.let(ProposalInbox::callerOf)
            // Off the JS thread: the trust check and the provider update can cold-start Inflow. Fire and forget; a failure is ignored.
            if (ref != null) WRITE_BACK.execute { runCatching { RunSuggestionActivity.markStarted(context, ref, caller, begun) } }
          }
      } catch (e: IllegalArgumentException) {
        Begin.Failed(e.message ?: Draft.NO_TEXT)
      }
      when (r) {
        is Begin.Started -> mapOf("runId" to r.runId, "error" to null)
        is Begin.Failed -> mapOf("runId" to null, "error" to r.message)
      }
    }

    // Only when it was, never a figure: those go to Jarvis's card alone.
    Function("brokerReadAt") { OwnerStore.broker(context).get()?.at?.toDouble() }
    Function("deleteBrokerReading") { OwnerStore.broker(context).clear() }

    Function("getLinkShares") { OwnerStore.linkShares(context) }
    Function("setLinkShare") { name: String, on: Boolean -> OwnerStore.setLinkShare(context, name, on) }

    Function("listSchedules") { Schedules.list(context).map(Schedules::toMap) }
    Function("saveSchedule") { input: Map<String, Any?> -> Schedules.save(context, input) }
    // Export and import: the owner starts both, picks the file in the system picker, and an import adds nothing until commitTaskImport.
    // The file holds the saved tasks and repeating tasks only: never the AI key, run history, route memory or anything a run saw.
    AsyncFunction("exportTasks") { promise: Promise ->
      val intent = Intent(Intent.ACTION_CREATE_DOCUMENT)
        .addCategory(Intent.CATEGORY_OPENABLE)
        .setType("application/json")
        .putExtra(Intent.EXTRA_TITLE, "Deputy tasks ${java.time.LocalDate.now()}.json")
      startPicker(promise, EXPORT_REQUEST, intent)
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("pickTaskImport") { promise: Promise ->
      pendingImport = null
      val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*")
      startPicker(promise, IMPORT_REQUEST, intent)
    }.runOnQueue(Queues.MAIN)

    // Returns how many repeating tasks were added (all switched off).
    Function("commitTaskImport") {
      val plan = pendingImport ?: return@Function mapOf("tasks" to 0, "schedules" to 0)
      pendingImport = null
      OwnerStore.addImportedTasks(context, plan.tasks)
      mapOf("tasks" to plan.tasks.size, "schedules" to Schedules.addImported(context, plan.schedules))
    }

    Function("cancelTaskImport") { pendingImport = null }

    Function("deleteSchedule") { id: String -> Schedules.delete(context, id) }
    Function("listScheduleRuns") { id: String -> Schedules.history(context, id) }

    Function("listApiKeys") { KeyVault.list(context, OwnerStore.settings(context)) }
    Function("addApiKey") { key: String -> KeyVault.add(context, key, OwnerStore.settings(context)) }
    Function("removeApiKey") { id: String -> KeyVault.remove(context, id) }
    AsyncFunction("testProvider") Coroutine { keyId: String -> AgentRuntime.testProvider(context, keyId) }

    Function("setPalette") { json: String -> StopChip.setPalette(json) }

    // The system speech dialog records the audio itself, so Deputy needs no microphone permission.
    Function("getSpeechLanguage") { OwnerStore.speechLanguage(context).id }
    Function("setSpeechLanguage") { id: String -> OwnerStore.setSpeechLanguage(context, id) }

    AsyncFunction("listen") { prompt: String, promise: Promise ->
      pendingSpeech?.resolve(null)
      pendingSpeech = promise
      val language = OwnerStore.speechLanguage(context)
      speechLanguage = language
      val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
        .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
        .putExtra(RecognizerIntent.EXTRA_LANGUAGE, language.tag)
        .putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, language.tag)
        .putExtra(RecognizerIntent.EXTRA_PROMPT, prompt)
      try {
        appContext.throwingActivity.startActivityForResult(intent, SPEECH_REQUEST)
      } catch (e: ActivityNotFoundException) {
        pendingSpeech = null
        promise.reject("ERR_NO_SPEECH", "This phone has no speech recognizer. Install or turn on the Google app, then try again.", e)
      }
    }.runOnQueue(Queues.MAIN)

    OnActivityResult { _, result ->
      if (result.requestCode == EXPORT_REQUEST || result.requestCode == IMPORT_REQUEST) {
        val pending = pendingFile
        if (pending == null || result.requestCode != pendingFileRequest) return@OnActivityResult
        pendingFile = null
        val uri = result.data?.data?.takeIf { result.resultCode == Activity.RESULT_OK }
        if (uri == null) {
          pending.resolve(null)
        } else if (result.requestCode == EXPORT_REQUEST) {
          Thread {
            try {
              val tasks = OwnerStore.tasks(context)
              val schedules = Schedules.list(context).map { TaskExport.ScheduleEntry(it.name, it.task, it.hour, it.minute, it.days, it.enabled) }
              val bytes = TaskExport.export(tasks, schedules).toByteArray(Charsets.UTF_8)
              context.contentResolver.openOutputStream(uri, "wt")?.use { it.write(bytes) } ?: throw java.io.IOException("no stream")
              pending.resolve(mapOf("tasks" to tasks.size, "schedules" to schedules.size))
            } catch (e: Exception) {
              // The picker already made the file: don't leave an empty one behind.
              runCatching { android.provider.DocumentsContract.deleteDocument(context.contentResolver, uri) }
              pending.reject("ERR_EXPORT", "Deputy couldn't write the file. Try again and pick another place to save it.", e)
            }
          }.start()
        } else {
          Thread {
            try {
              val bytes = context.contentResolver.openInputStream(uri)?.use { it.readNBytes(TaskExport.MAX_BYTES + 1) } ?: throw java.io.IOException("no stream")
              val plan = TaskExport.plan(TaskExport.parse(bytes), OwnerStore.tasks(context), Schedules.list(context).map { it.task })
              pendingImport = plan
              pending.resolve(mapOf("tasks" to plan.tasks.size, "schedules" to plan.schedules.size, "skipped" to plan.skipped, "summary" to plan.summary(),
                "taskItems" to plan.tasks.map { mapOf("name" to it.name, "task" to it.task, "apps" to it.apps) },
                "scheduleItems" to plan.schedules.map { mapOf("name" to it.name, "task" to it.task, "hour" to it.hour, "minute" to it.minute, "days" to it.days.sorted().map { d -> d.value }) }))
            } catch (e: TaskExport.Refused) {
              pending.reject("ERR_IMPORT", e.message, e)
            } catch (e: Exception) {
              pending.reject("ERR_IMPORT", "Deputy couldn't read that file. Pick it again.", e)
            }
          }.start()
        }
        return@OnActivityResult
      }
      if (result.requestCode != SPEECH_REQUEST) return@OnActivityResult
      val text = result.data?.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS)?.firstOrNull()
      val pending = pendingSpeech
      pendingSpeech = null
      when (val outcome = SpeechResult.map(result.resultCode, text, speechLanguage)) {
        is SpeechOutcome.Heard -> pending?.resolve(outcome.text)
        SpeechOutcome.Nothing -> pending?.resolve(null)
        is SpeechOutcome.Failed -> pending?.reject("ERR_SPEECH", outcome.message, null)
      }
    }

    AsyncFunction("dumpForegroundTree") Coroutine { delaySeconds: Int ->
      delay(delaySeconds.coerceIn(0, 30) * 1000L)
      val service = DeputyAccessibilityService.instance
      val r = service?.let { withContext(Dispatchers.Default) { it.dumpForeground() } }
      mapOf(
        "pkg" to r?.pkg,
        "nodes" to (r?.nodes ?: 0),
        "text" to (r?.text ?: NOT_CONNECTED),
      )
    }

    Function("copyToClipboard") { text: String ->
      // Screen text can hold codes and messages: keep it out of the clipboard preview and keyboard history.
      val clip = ClipData.newPlainText("Deputy", text)
      clip.description.extras = PersistableBundle().apply { putBoolean(ClipDescription.EXTRA_IS_SENSITIVE, true) }
      context.getSystemService(ClipboardManager::class.java).setPrimaryClip(clip)
    }
  }
}
