package expo.modules.aihubcore

import android.app.Activity
import android.app.AlarmManager
import android.app.KeyguardManager
import android.app.StatusBarManager
import android.app.role.RoleManager
import android.app.usage.StorageStatsManager
import android.content.ActivityNotFoundException
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.drawable.Icon
import android.os.BatteryManager
import android.os.Build
import android.os.storage.StorageManager
import android.provider.Settings
import android.speech.RecognizerIntent
import androidx.fragment.app.FragmentActivity
import androidx.lifecycle.Lifecycle
import expo.modules.aihubcore.android.Fingerprint
import expo.modules.aihubcore.android.HubStore
import expo.modules.aihubcore.android.JarvisReader
import expo.modules.aihubcore.android.OwnHub
import expo.modules.aihubcore.applink.AppLinkTarget
import expo.modules.aihubcore.applink.SiblingPackages
import expo.modules.aihubcore.core.CardTurn
import expo.modules.aihubcore.core.JarvisLinks
import expo.modules.aihubcore.core.JarvisSwitch
import expo.modules.aihubcore.core.OwnerAnswer
import expo.modules.kotlin.Promise
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.lang.ref.WeakReference
import java.util.concurrent.atomic.AtomicReference
import kotlinx.serialization.json.JsonPrimitive

/** Jarvis's card closes itself once it is out of sight, except while the speech window or another app it opened is in front of it. */
object JarvisCard {
  const val ACTIVITY = "com.haroon.aihub.JarvisActivity"
  const val TILE = "com.haroon.aihub.JarvisTileService"

  val turn = CardTurn()

  @Volatile var waiting = false

  /** An open card was opened again: which entry, and its new number. */
  @Volatile var onRestart: ((own: Boolean, card: Int) -> Unit)? = null

  // React's own "current activity" is empty while another app's answer comes back, just when the card has to act.
  @Volatile private var open = WeakReference<Activity>(null)

  /** One card at a time: the one before loses its turn, and its screen goes with what was in it. */
  fun show(activity: Activity) {
    open.get()?.takeIf { it !== activity && !it.isFinishing }?.finishAndRemoveTask()
    open = WeakReference(activity)
    waiting = false
    turn.next()
  }

  /** Out of sight: the next private answer has to ask again. */
  fun left(activity: Activity) {
    if (open.get() === activity) turn.lock()
  }

  /** The screen of that card, or null when it was closed or replaced. */
  fun activity(card: Int): Activity? = open.get()?.takeIf { turn.holds(card) && !it.isFinishing }
}

/** The phone's side of Jarvis (apps/ai-hub/src/jarvis). Of other apps it reads Deputy's last reading of the broker app, after the fingerprint, and two lists of Inflow's, after it too unless the owner chose "Without" there. */
class JarvisModule : Module() {
  private val context: Context
    get() = requireNotNull(appContext.reactContext) { "React context unavailable" }

  // The open speech window and the open hand-over. A newer one settles an older one whose answer never came.
  private val speech = AtomicReference<Promise?>(null)
  private val handOver = AtomicReference<Promise?>(null)

  override fun definition() = ModuleDefinition {
    Name("Jarvis")

    Events(RESTART)

    OnCreate { JarvisCard.onRestart = { own, card -> sendEvent(RESTART, mapOf("own" to own, "card" to card)) } }

    OnDestroy {
      JarvisCard.onRestart = null
      speech.getAndSet(null)?.resolve(null)
      handOver.getAndSet(null)?.resolve(JarvisLinks.CANCELLED)
      JarvisCard.waiting = false
    }

    AsyncFunction("ask") Coroutine { requestJson: String -> OwnHub.ask(context, requestJson) }

    Function("phoneFacts") { phoneFacts() }

    // The phone's speech app records the audio itself, so AI hub needs no microphone permission.
    AsyncFunction("listen") { card: Int, tag: String, prompt: String, promise: Promise ->
      if (locked()) return@AsyncFunction promise.resolve(null)
      val activity = JarvisCard.activity(card) ?: return@AsyncFunction promise.resolve(null)
      speech.getAndSet(promise)?.resolve(null)
      val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
        .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
        .putExtra(RecognizerIntent.EXTRA_LANGUAGE, tag)
        .putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, tag)
        .putExtra(RecognizerIntent.EXTRA_PROMPT, prompt)
      JarvisCard.waiting = true
      try {
        activity.startActivityForResult(intent, JarvisCard.turn.speechCode)
      } catch (e: ActivityNotFoundException) {
        JarvisCard.waiting = false
        speech.set(null)
        promise.reject("no_speech", "This phone has no speech recognizer. Install or turn on the Google app, or type instead.", e)
      }
    }.runOnQueue(Queues.MAIN)

    // Once for each card, and only while it is in sight.
    AsyncFunction("unlock") Coroutine { card: Int ->
      val activity = JarvisCard.activity(card) as? FragmentActivity
      val answer = when {
        JarvisCard.turn.unlocked(card) -> OwnerAnswer.YES
        activity == null || locked() -> OwnerAnswer.NOT_ASKED
        else -> Fingerprint.ask(activity)
      }
      mapOf("ok" to JarvisCard.turn.unlock(card, answer, inSight(card), locked()), "message" to answer.message)
    }

    // Asked before every private answer: one word, never a row. On a phone without a screen lock "Without" still asks, and Fingerprint then says what to set up.
    AsyncFunction("asks") Coroutine { card: Int, app: String ->
      if (!JarvisCard.turn.holds(card) || locked()) return@Coroutine JarvisSwitch.FINGERPRINT
      val says = JarvisReader.asks(context, app)
      val open = JarvisCard.turn.openInflow(card, says == JarvisSwitch.NOTHING && secure(), inSight(card), locked())
      if (says == JarvisSwitch.NOTHING && !open) JarvisSwitch.FINGERPRINT else says
    }

    AsyncFunction("readInflow") Coroutine { card: Int, share: String, from: Double, to: Double ->
      ifOpen(card, JarvisCard.turn::inflowOpen) { JarvisReader.inflow(context, share, from.toLong(), to.toLong()) }
    }

    AsyncFunction("readBroker") Coroutine { card: Int -> ifOpen(card, JarvisCard.turn::unlocked) { JarvisReader.broker(context) } }

    // Opens the other app's own screen; what happens there is the owner's tap. The answer is one of JarvisLinks' words.
    AsyncFunction("handOver") { card: Int, action: String, extras: Map<String, Any?>, promise: Promise ->
      val activity = JarvisCard.activity(card) ?: return@AsyncFunction promise.resolve(JarvisLinks.CANCELLED)
      val start = JarvisLinks.plan(action, extras) ?: return@AsyncFunction promise.resolve(JarvisLinks.REFUSED)
      val intent = Intent(action).setPackage(start.pkg)
      start.extras.forEach { (key, value) ->
        when (value) {
          is String -> intent.putExtra(key, value)
          is Long -> intent.putExtra(key, value)
        }
      }
      if (!AppLinkTarget.trustedActivity(activity, intent)) return@AsyncFunction promise.resolve(JarvisLinks.NOT_INSTALLED)
      handOver.getAndSet(promise)?.resolve(JarvisLinks.CANCELLED)
      JarvisCard.waiting = true
      val failed = try {
        activity.startActivityForResult(intent, JarvisCard.turn.handOverCode)
        null
      } catch (_: ActivityNotFoundException) {
        JarvisLinks.NOT_INSTALLED
      } catch (_: SecurityException) {
        JarvisLinks.REFUSED
      }
      if (failed != null) {
        JarvisCard.waiting = false
        handOver.getAndSet(null)?.resolve(failed)
      }
    }.runOnQueue(Queues.MAIN)

    OnActivityResult { _, payload ->
      when (payload.requestCode) {
        JarvisCard.turn.speechCode -> {
          JarvisCard.waiting = false
          val heard = payload.data?.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS)?.firstOrNull()
          speech.getAndSet(null)?.resolve(mapOf("code" to payload.resultCode, "text" to heard))
        }
        JarvisCard.turn.handOverCode -> {
          JarvisCard.waiting = false
          handOver.getAndSet(null)?.resolve(JarvisLinks.outcome(payload.resultCode == Activity.RESULT_OK, payload.data?.getStringExtra("code")))
        }
      }
    }

    // The app that has the answer, opened as from the home screen. Nothing goes with it.
    Function("openApp") { app: String ->
      val pkg = APPS[app] ?: return@Function false
      val intent = context.packageManager.getLaunchIntentForPackage(pkg) ?: return@Function false
      start(intent)
    }

    Function("openCard") { start(Intent().setClassName(context, JarvisCard.ACTIVITY)) }

    Function("closeCard") { card: Int ->
      JarvisCard.activity(card)?.let { it.runOnUiThread(it::finishAndRemoveTask) }
      Unit
    }

    Function("openedFrom") { card: Int -> JarvisCard.turn.from(card) }

    Function("isLocked") { locked() }

    Function("isAssistant") {
      Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && context.getSystemService(RoleManager::class.java)?.isRoleHeld(RoleManager.ROLE_ASSISTANT) == true
    }

    // Only the owner can choose the assistant, on Android's own page.
    Function("openAssistantSettings") {
      listOf(Settings.ACTION_VOICE_INPUT_SETTINGS, Settings.ACTION_MANAGE_DEFAULT_APPS_SETTINGS).any { start(Intent(it)) }
    }

    // Android asks the owner itself. `unsupported` below Android 13 or when the phone's panel doesn't take the request.
    AsyncFunction("addTile") { promise: Promise ->
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return@AsyncFunction promise.resolve("unsupported")
      val icon = context.resources.getIdentifier("jarvis_tile", "drawable", context.packageName)
      context.getSystemService(StatusBarManager::class.java).requestAddTileService(
        ComponentName(context.packageName, JarvisCard.TILE), "Jarvis", Icon.createWithResource(context, icon), context.mainExecutor,
      ) { result ->
        promise.resolve(
          when (result) {
            StatusBarManager.TILE_ADD_REQUEST_RESULT_TILE_ADDED, StatusBarManager.TILE_ADD_REQUEST_RESULT_TILE_ALREADY_ADDED -> "added"
            StatusBarManager.TILE_ADD_REQUEST_RESULT_TILE_NOT_ADDED -> "not_added"
            else -> "unsupported"
          },
        )
      }
    }.runOnQueue(Queues.MAIN)

    Function("getLanguage") { HubStore.get(context).get(LANGUAGE)?.trim('"') }
    Function("setLanguage") { id: String -> HubStore.get(context).put(LANGUAGE, JsonPrimitive(id).toString()) }
  }

  private suspend fun ifOpen(card: Int, open: (Int) -> Boolean, read: suspend () -> Map<String, Any?>): Map<String, Any?> {
    // In sight too: a card can be left between the check in `asks` and the moment it is opened. Under the closing fingerprint prompt it is in sight.
    fun may() = open(card) && inSight(card) && !locked()
    if (!may()) return LOCKED
    val reply = read()
    // Left, replaced or locked while the other app was answering: the rows stay here.
    return if (may()) reply else LOCKED
  }

  private fun inSight(card: Int) = (JarvisCard.activity(card) as? FragmentActivity)?.lifecycle?.currentState?.isAtLeast(Lifecycle.State.STARTED) == true

  private fun locked() = context.getSystemService(KeyguardManager::class.java).isKeyguardLocked

  private fun secure() = context.getSystemService(KeyguardManager::class.java).isDeviceSecure

  private fun start(intent: Intent): Boolean = try {
    context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    true
  } catch (_: ActivityNotFoundException) {
    false
  }

  private fun phoneFacts(): Map<String, Any?> {
    val battery = context.getSystemService(BatteryManager::class.java)
    val alarm = context.getSystemService(AlarmManager::class.java).nextAlarmClock
    val setter = alarm?.showIntent?.creatorPackage
    val stats = { context.getSystemService(StorageStatsManager::class.java) }
    return mapOf(
      "alarmAt" to alarm?.triggerTime?.toDouble(),
      "alarmApp" to setter?.let { runCatching { context.packageManager.run { getApplicationLabel(getApplicationInfo(it, 0)).toString() } }.getOrNull() },
      // Android answers with a negative number when it can't tell.
      "battery" to battery.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY).takeIf { it in 0..100 },
      "charging" to battery.isCharging,
      "freeBytes" to runCatching { stats().getFreeBytes(StorageManager.UUID_DEFAULT).toDouble() }.getOrNull(),
      "totalBytes" to runCatching { stats().getTotalBytes(StorageManager.UUID_DEFAULT).toDouble() }.getOrNull(),
    )
  }

  private companion object {
    val LOCKED = mapOf<String, Any?>("status" to "locked")
    const val RESTART = "onRestart"
    const val LANGUAGE = "jarvis_language"
    val APPS = mapOf("inflow" to SiblingPackages.INFLOW)
  }
}
