package expo.modules.deputyagent.applink

import android.app.Activity
import android.content.pm.PackageManager

// Canonical copy-in (only `package` changes). callingPackage is null unless the caller used startActivityForResult
// from an Activity, so a start from a service, a notification or a plain startActivity is always refused.
object AppLinkActivityCaller {
  fun allowedActivityCaller(callingPackage: String?, signaturesMatch: Boolean): Boolean =
    !callingPackage.isNullOrEmpty() && signaturesMatch

  fun allowed(activity: Activity): Boolean = runCatching {
    allowedFrom(activity.callingPackage) { activity.packageManager.checkSignatures(it, activity.packageName) }
  }.getOrDefault(false)

  /** What allowed() decides: the calling package and, only when there is one, checkSignatures(caller, this app). Pure, so JVM tests drive it. */
  fun allowedFrom(callingPackage: String?, signatureResult: (String) -> Int): Boolean =
    allowedActivityCaller(callingPackage, !callingPackage.isNullOrEmpty() && signatureResult(callingPackage) == PackageManager.SIGNATURE_MATCH)
}
