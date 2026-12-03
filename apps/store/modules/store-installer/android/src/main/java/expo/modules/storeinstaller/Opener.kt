package expo.modules.storeinstaller

import android.content.Context
import android.content.Intent
import expo.modules.storeinstaller.applink.AppLinkTarget
import expo.modules.storeinstaller.applink.SiblingPackages
import expo.modules.storeinstaller.core.Launch

/** Opens one of the owner's apps from its Store row, on a tap only: its launcher screen, no extras, signer checked first. */
object Opener {
  fun open(context: Context, packageName: String): Boolean {
    if (!Launch.allowed(packageName, SiblingPackages.ALL.values, context.packageName)) return false
    val intent = context.packageManager.getLaunchIntentForPackage(packageName) ?: return false
    if (!AppLinkTarget.trustedActivity(context, intent, requireLinkPermission = false)) return false
    return runCatching { context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }.isSuccess
  }
}
