package expo.modules.aihubclient

import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import expo.modules.aihubclient.core.HubService
import expo.modules.aihubclient.core.HubTrust

/** The way to Jarvis's card in AI hub (OPEN_JARVIS in app-link-contract). Nothing of this app goes along: the start holds an action and a name. */
object JarvisLink {
  const val ACTION = "com.haroon.aihub.action.OPEN_JARVIS"
  const val REQUEST_CODE = 0x4a56

  /** Null while AI hub is missing, too old or has no Groq key: it switches that screen off then. One question to Android, and AI hub isn't started for it. */
  fun intent(context: Context): Intent? {
    val pm = context.packageManager
    val sameSigner = pm.checkSignatures(context.packageName, HubTrust.PACKAGE) == PackageManager.SIGNATURE_MATCH
    @Suppress("DEPRECATION")
    val found = pm.queryIntentActivities(Intent(ACTION).setPackage(HubTrust.PACKAGE), 0).mapNotNull { r ->
      r.activityInfo?.let { HubService(it.packageName, it.name, it.permission, it.exported) }
    }
    val screen = HubTrust.jarvisScreen(sameSigner, found) ?: return null
    return Intent(ACTION).setClassName(screen.pkg, screen.name)
  }
}
