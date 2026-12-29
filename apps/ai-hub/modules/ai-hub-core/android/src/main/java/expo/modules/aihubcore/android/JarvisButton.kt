package expo.modules.aihubcore.android

import android.content.ComponentName
import android.content.Context
import android.content.pm.PackageManager
import expo.modules.aihubcore.core.Service
import expo.modules.aihubcore.core.serviceOf
import kotlin.concurrent.thread

/**
 * The other apps show their Jarvis button only while Android finds this way in, so it is switched on with the first Groq key and off with the last.
 * That makes their check one question to Android, which starts no app.
 */
object JarvisButton {
  const val ACTIVITY = "com.haroon.aihub.JarvisLinkActivity"

  /** On its own thread: opening the keys can take a while, and this runs whenever AI hub starts. */
  fun sync(context: Context) {
    thread(name = "jarvis-button") { runCatching { write(context) } }
  }

  // One at a time, so the last one to run has read the newest keys.
  @Synchronized private fun write(context: Context) {
    val groq = KeyVault.get(context).list().any { serviceOf(it) == Service.GROQ }
    context.packageManager.setComponentEnabledSetting(
      ComponentName(context.packageName, ACTIVITY),
      if (groq) PackageManager.COMPONENT_ENABLED_STATE_ENABLED else PackageManager.COMPONENT_ENABLED_STATE_DEFAULT,
      PackageManager.DONT_KILL_APP,
    )
  }
}
