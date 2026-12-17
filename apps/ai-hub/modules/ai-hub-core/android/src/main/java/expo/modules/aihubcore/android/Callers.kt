package expo.modules.aihubcore.android

import android.content.Context
import android.content.pm.PackageManager
import android.os.Process
import expo.modules.aihubcore.core.Decision
import expo.modules.aihubcore.core.decideCallers

class Caller(val uid: Int, val pkg: String, val decision: Decision)

object Callers {
  // `uid` must come from Binder.getCallingUid() on the binder thread.
  fun identify(context: Context, uid: Int, switches: Map<String, Boolean>): Caller {
    val pm = context.packageManager
    return from(uid, pm.getPackagesForUid(uid)?.toList(), pm.checkSignatures(Process.myUid(), uid), switches, context.packageName)
  }

  /** What identify decides from Android's answers: the uid's packages and checkSignatures(hub, uid). Pure, so JVM tests drive it. */
  fun from(uid: Int, packages: List<String>?, signatureResult: Int, switches: Map<String, Boolean>, hubPackage: String): Caller {
    val pkgs = packages.orEmpty()
    return Caller(uid, pkgs.firstOrNull().orEmpty(), decideCallers(pkgs, signatureResult == PackageManager.SIGNATURE_MATCH, switches, hubPackage))
  }
}
