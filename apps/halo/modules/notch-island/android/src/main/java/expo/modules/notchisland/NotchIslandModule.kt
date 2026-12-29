package expo.modules.notchisland

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.provider.Settings
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.notchisland.android.NotchAccessibilityService
import expo.modules.notchisland.android.NotchPrefs
import expo.modules.notchisland.android.NotchWatch
import expo.modules.notchisland.core.NotchSettings
import expo.modules.notchisland.core.listenerEnabled
import expo.modules.notchisland.core.serviceEnabled

class NotchIslandModule : Module() {
  private val context: Context
    get() = requireNotNull(appContext.reactContext) { "React context unavailable" }

  override fun definition() = ModuleDefinition {
    Name("NotchIsland")

    Function("isRunning") { NotchAccessibilityService.running }

    // Whether Settings lists the Notch accessibility service as switched on, even when the phone has stopped it.
    Function("isServiceEnabled") {
      serviceEnabled(
        Settings.Secure.getString(context.contentResolver, Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES),
        context.packageName,
        NotchAccessibilityService::class.java.name,
      )
    }

    Function("openAccessibilitySettings") {
      context.startActivity(NotchWatch.settingsIntent(context))
    }

    // The switch was on and is off now, and the person has not said to keep it off.
    Function("wentOff") { NotchWatch.reported(context) == false }

    Function("keepOff") { NotchWatch.keepOff(context) }

    Function("isListenerAllowed") {
      listenerEnabled(
        Settings.Secure.getString(context.contentResolver, "enabled_notification_listeners"),
        // The app's one listener lives in halo-engine, which depends on this module, so it is named here.
        ComponentName(context.packageName, "expo.modules.haloengine.android.HaloListener").flattenToString(),
      )
    }

    Function("openNotificationAccessSettings") {
      context.startActivity(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }

    Function("getSettings") { NotchPrefs.load(context).toJson() }

    Function("setSettings") { json: String ->
      NotchPrefs.save(context, NotchSettings.parse(json))
      NotchAccessibilityService.instance?.reapply()
      Unit
    }
  }
}
