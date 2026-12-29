package expo.modules.haloengine

import android.Manifest
import android.app.NotificationManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.PowerManager
import android.provider.Settings
import expo.modules.haloengine.android.AodPreviewActivity
import expo.modules.haloengine.android.AppIcons
import expo.modules.haloengine.android.Backgrounds
import expo.modules.haloengine.android.BatteryAccess
import expo.modules.haloengine.android.BatteryNotes
import expo.modules.haloengine.android.BatteryStore
import expo.modules.haloengine.android.BatteryWatch
import expo.modules.haloengine.android.Comebacks
import expo.modules.haloengine.android.FacePreview
import expo.modules.haloengine.android.HaloListener
import expo.modules.haloengine.android.HaloService
import expo.modules.haloengine.android.Heartbeat
import expo.modules.haloengine.android.Links
import expo.modules.haloengine.android.NotifyFlash
import expo.modules.haloengine.android.PickBackgroundContract
import expo.modules.haloengine.android.ProbeLog
import expo.modules.haloengine.android.RuleInputs
import expo.modules.haloengine.android.SettingsStore
import expo.modules.haloengine.android.ThemeFiles
import expo.modules.haloengine.applink.AppLinkTarget
import expo.modules.haloengine.core.Faces
import expo.modules.haloengine.core.LinkStatus
import expo.modules.haloengine.core.Patterns
import expo.modules.haloengine.core.ReadyThemes
import expo.modules.haloengine.core.SettingsCodec
import expo.modules.haloengine.core.Settings as HaloSettings
import expo.modules.haloengine.core.SettingsFileData
import expo.modules.haloengine.core.Themes
import expo.modules.kotlin.activityresult.AppContextActivityResultLauncher
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.util.UUID

private const val STATUS_EVENT = "onStatus"
private const val FACE_ADDED_EVENT = "onFaceAdded"

class HaloEngineModule : Module() {
  private val context: Context
    get() = requireNotNull(appContext.reactContext) { "React context unavailable" }

  private fun open(intent: Intent) = context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))

  private fun status(): Map<String, Any?> = mapOf(
    "running" to HaloService.running,
    "overlayAllowed" to Settings.canDrawOverlays(context),
    "listenerAllowed" to context.getSystemService(NotificationManager::class.java)
      .isNotificationListenerAccessGranted(ComponentName(context, HaloListener::class.java)),
    "audioAllowed" to (context.checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED),
    "notificationsAllowed" to context.getSystemService(NotificationManager::class.java).areNotificationsEnabled(),
    "batteryUnrestricted" to context.getSystemService(PowerManager::class.java).isIgnoringBatteryOptimizations(context.packageName),
    "usageAllowed" to RuleInputs.usageAllowed(context),
    "audio" to HaloService.audio,
    "playingApp" to HaloService.playingApp,
    "frameP95Ms" to HaloService.frameP95Ms,
  )

  private lateinit var picker: AppContextActivityResultLauncher<String, Uri?>
  private lateinit var saveFile: AppContextActivityResultLauncher<String, Uri?>
  private lateinit var openFile: AppContextActivityResultLauncher<String, Uri?>

  // The file the owner picked and the lines the screen showed for it; nothing is applied until applyImport with this token.
  private class PendingImport(val token: String, val file: SettingsFileData, val changes: List<String>)
  @Volatile private var pending: PendingImport? = null

  @Volatile private var page: String? = null

  // Any app may open Halo with this extra; all it can do is show Halo's own battery page. Reopening from Recents sends the old one again.
  private fun readPage(i: Intent) {
    // Extras made to break unparcelling throw on the first read.
    runCatching {
      if (i.getStringExtra(BatteryNotes.EXTRA_PAGE) == BatteryNotes.PAGE && i.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY == 0) page = BatteryNotes.PAGE
      i.removeExtra(BatteryNotes.EXTRA_PAGE)
    }
  }

  override fun definition() = ModuleDefinition {
    Name("HaloEngine")

    RegisterActivityContracts {
      picker = registerForActivityResult(PickBackgroundContract())
      saveFile = registerForActivityResult(ThemeFiles.CreateContract())
      openFile = registerForActivityResult(ThemeFiles.OpenContract())
    }

    Events(STATUS_EVENT, FACE_ADDED_EVENT)

    OnNewIntent { readPage(it) }

    OnCreate {
      HaloService.onChange = { sendEvent(STATUS_EVENT, status()) }
      SettingsStore.onFaceAdded = { sendEvent(FACE_ADDED_EVENT) }
    }

    // The service outlives React on purpose (it is the product); only the event hook is dropped.
    OnDestroy {
      HaloService.onChange = null
      SettingsStore.onFaceAdded = null
    }

    Function("start") {
      Comebacks.startByPerson(context, "button")
    }

    Function("stop") {
      Comebacks.stop(context)
      HaloService.stop(context)
    }

    // The app calls this when it comes to the front, which is when overlay access may have just been granted.
    // It also brings a killed service back (phone bug 2026-11-18), unless the owner pressed Stop.
    Function("getStatus") {
      if (!HaloService.running && !Comebacks.stopped(context) && SettingsStore.serviceWanted(context)) {
        Comebacks.startByPerson(context, "app")
      }
      HaloService.retryWindow()
      Heartbeat.beat(context)
      Links.opened(context)
      Comebacks.lookAtNotch(context, "app")
      status()
    }

    Function("openPermission") { kind: String ->
      open(
        when (kind) {
          "overlay" -> Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:${context.packageName}"))
          "listener" -> Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)
          "battery" -> Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)
          "appDetails" -> Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${context.packageName}"))
          "usage" -> Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS)
          else -> throw IllegalArgumentException("Unknown permission kind: $kind")
        },
      )
    }

    // The battery page. Only the watch in HaloService writes; these read, except the delete.
    Function("batteryNow") { BatteryWatch.now(context) }

    AsyncFunction("batteryHistory") Coroutine { -> withContext(Dispatchers.IO) { BatteryWatch.history(context) } }

    AsyncFunction("deleteBatteryHistory") Coroutine { -> withContext(Dispatchers.IO) { BatteryStore.get(context).clear() } }

    AsyncFunction("checkBatteryAccess") Coroutine { -> withContext(Dispatchers.IO) { BatteryAccess.check(context) } }

    // The page a tapped notification asked for, once.
    Function("takePage") {
      appContext.currentActivity?.intent?.let(::readPage)
      page.also { page = null }
    }

    // A1: Halo's own last read per switch that is on: ids, reach, counts and a time; no text from another app.
    Function("linkStatus") { Links.status(context) }

    // A1: "Open Inflow" and the like on the Links screen. Only the four apps Halo reads from, by Halo's own table; the
    // launcher is not a link action, so it need not require the link permission, but package and signature are checked
    // first (the waiting bubble's rule). The intent carries nothing. False means not installed: nothing is started.
    Function("openSibling") { app: String ->
      val pkg = LinkStatus.SIBLINGS[app] ?: return@Function false
      val i = context.packageManager.getLaunchIntentForPackage(pkg) ?: return@Function false
      if (!AppLinkTarget.trustedActivity(context, i, requireLinkPermission = false)) return@Function false
      runCatching { appContext.currentActivity?.startActivity(i) ?: open(i) }.isSuccess
    }

    Function("probeLog") { ProbeLog.read(context) }

    Function("clearProbeLog") { ProbeLog.clear(context) }

    Function("getSettings") { SettingsStore.readForApp(context) }

    Function("setSettings") { json: String -> SettingsStore.writeFromApp(context, json) }

    Function("setPreview") { on: Boolean -> HaloService.setPreview(context, on) }

    // Launchable apps for the per-app lists: apps that have notified first, then by label.
    AsyncFunction("listApps") {
      val pm = context.packageManager
      val notified = NotifyFlash.notified(context)
      val launcher = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
      pm.queryIntentActivities(launcher, PackageManager.ResolveInfoFlags.of(0))
        .distinctBy { it.activityInfo.packageName }
        .filter { it.activityInfo.packageName != context.packageName }
        .map { Triple(it.activityInfo.packageName, it.activityInfo.applicationInfo.loadLabel(pm).toString(), it.activityInfo.packageName in notified) }
        .sortedWith(compareBy({ !it.third }, { it.second.lowercase() }))
        .map { (pkg, label, n) -> mapOf("pkg" to pkg, "label" to label, "notified" to n) }
    }

    AsyncFunction("appIconUri") { pkg: String -> AppIcons.iconUri(context, pkg) }

    // Names are the ids in plain words ("pulse-ring" -> "Pulse ring"), so the app never hard-codes ids.
    Function("listPatterns") {
      Patterns.all.map { make ->
        val p = make()
        mapOf("id" to p.id, "family" to p.family.name.lowercase(), "name" to p.id.replace('-', ' ').replaceFirstChar { it.uppercase() })
      }
    }

    // One light style as the edges draw it, as a PNG in the cache folder; returns its file:// URI.
    AsyncFunction("renderStyle") Coroutine { patternId: String, colours: List<String>, width: Int, height: Int ->
      withContext(Dispatchers.IO) { FacePreview.renderStyle(context, patternId, colours, width, height) }
    }

    // Theme photos. false = the owner cancelled the picker. Deleting a theme calls clearBackground first.
    AsyncFunction("pickBackground") Coroutine { themeId: String ->
      require(Themes.validId(themeId)) { "Invalid theme id" }
      require(SettingsStore.load(context).themes.any { it.id == themeId }) { "Unknown theme" }
      val uri = withContext(Dispatchers.Main) { picker.launch(themeId) } ?: return@Coroutine false
      withContext(Dispatchers.IO) {
        Backgrounds.save(context, themeId, uri)
        Backgrounds.setPhoto(context, themeId, true)
      }
    }

    AsyncFunction("clearBackground") Coroutine { themeId: String ->
      withContext(Dispatchers.IO) {
        Backgrounds.delete(context, themeId)
        Backgrounds.setPhoto(context, themeId, false)
      }
      Unit
    }

    // Settings and themes to a file, only on the owner's tap and only where they pick. false = the picker was closed.
    AsyncFunction("exportSettings") Coroutine { ->
      val bytes = withContext(Dispatchers.IO) { ThemeFiles.fileBytes(context) }
        ?: throw CodedException("BACKUP_TOO_BIG", "The theme photos make the file too big to load again. Remove one, then save again.", null)
      val uri = withContext(Dispatchers.Main) { saveFile.launch(ThemeFiles.suggestedName()) } ?: return@Coroutine false
      if (!withContext(Dispatchers.IO) { ThemeFiles.export(context, uri, bytes) }) {
        throw CodedException("SAVE_FAILED", "Halo could not save the file. Try again, or pick another folder.", null)
      }
      true
    }

    // Reads a file the owner picks and says what an import would change; nothing changes yet. null = the picker was closed.
    AsyncFunction("pickImport") Coroutine { ->
      pending = null
      val uri = withContext(Dispatchers.Main) { openFile.launch("open") } ?: return@Coroutine null
      when (val r = withContext(Dispatchers.IO) { ThemeFiles.read(context, uri) }) {
        is ThemeFiles.Read.Ok -> {
          val p = PendingImport(UUID.randomUUID().toString(), r.file, r.plan.changes)
          pending = p
          mapOf("token" to p.token, "changes" to p.changes)
        }
        ThemeFiles.Read.TooBig -> throw CodedException("TOO_BIG", "That file is too big to be a Halo settings file.", null)
        ThemeFiles.Read.NotHalo -> throw CodedException("NOT_HALO_FILE", "That is not a Halo settings file.", null)
        ThemeFiles.Read.Failed -> throw CodedException("READ_FAILED", "Halo could not read that file. Try again.", null)
      }
    }

    // Applies the import the screen showed, on the owner's tap; planned again first, and refused if it would now do something else.
    AsyncFunction("applyImport") Coroutine { token: String ->
      val p = pending?.takeIf { it.token == token } ?: throw CodedException("NO_IMPORT", "Pick the file again.", null)
      pending = null
      withContext(Dispatchers.IO) {
        if (!ThemeFiles.apply(context, p.file, p.changes)) throw CodedException("CHANGED", "Your settings changed since the file was read. Pick the file again.", null)
      }
      Unit
    }

    Function("cancelImport") { pending = null }

    // Over the app, never over the keyguard; an unknown id shows the theme the always-on screen would pick now.
    Function("previewAod") { themeId: String ->
      val i = Intent(context, AodPreviewActivity::class.java).putExtra(AodPreviewActivity.EXTRA_THEME, themeId)
      appContext.currentActivity?.startActivity(i) ?: open(i)
    }

    // Every face, as the face grid shows them; a face added to Faces.all appears here by itself.
    Function("listFaces") {
      Faces.all.map { make ->
        val f = make()
        mapOf("id" to f.id, "name" to f.name, "supportsSeconds" to f.supportsSeconds)
      }
    }

    // One face with these options and colours on black, as a PNG in the cache folder; returns its file:// URI.
    AsyncFunction("renderFaceThumb") Coroutine { faceId: String, options: Map<String, Any?>, colours: List<String>, width: Int, height: Int ->
      withContext(Dispatchers.IO) { FacePreview.renderThumb(context, faceId, options, colours, width, height) }
    }

    // The gallery behind "Add theme": each theme as a settings document that holds only it, so the app reads it with the reader it has.
    Function("readyThemes") {
      ReadyThemes.groups.map { g -> mapOf("name" to g.name, "themes" to g.themes.map { SettingsCodec.encode(HaloSettings(themes = listOf(it))) }) }
    }

    // One of them as a PNG in the cache folder; returns its file:// URI.
    AsyncFunction("renderReadyTheme") Coroutine { id: String, width: Int, height: Int ->
      withContext(Dispatchers.IO) { FacePreview.renderReady(context, id, width, height) }
    }

    // A PNG of the theme's face on its background, in the cache folder; returns its file:// URI.
    AsyncFunction("renderFacePreview") Coroutine { themeId: String, width: Int, height: Int ->
      withContext(Dispatchers.IO) { FacePreview.render(context, themeId, width, height) }
    }
  }
}
