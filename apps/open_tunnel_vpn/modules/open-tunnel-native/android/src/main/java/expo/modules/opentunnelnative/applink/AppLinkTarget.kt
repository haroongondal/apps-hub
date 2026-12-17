package expo.modules.opentunnelnative.applink

import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager

// Canonical copy-in (only `package` changes). Before reading a sibling's provider or sending it an intent, check that the
// app Android resolved to is that sibling and is signed with our key: another app can take a package's authority or name first.
object AppLinkTarget {
  const val LINK_PERMISSION = "com.haroon.permission.AUTOPILOT"

  enum class Reason { UNKNOWN_SIBLING, WRONG_PACKAGE, SIGNATURE_MISMATCH }

  sealed interface Decision {
    data object Trusted : Decision
    data object NotInstalled : Decision
    data class Spoofed(val reason: Reason) : Decision
  }

  fun decide(expectedPackage: String, resolvedPackage: String?, signaturesMatch: Boolean): Decision = when {
    expectedPackage !in SiblingPackages.ALL.values -> Decision.Spoofed(Reason.UNKNOWN_SIBLING)
    resolvedPackage.isNullOrEmpty() -> Decision.NotInstalled
    resolvedPackage != expectedPackage -> Decision.Spoofed(Reason.WRONG_PACKAGE)
    !signaturesMatch -> Decision.Spoofed(Reason.SIGNATURE_MISMATCH)
    else -> Decision.Trusted
  }

  fun trustedProvider(context: Context, authority: String, expectedPackage: String): Boolean = runCatching {
    val resolved = context.packageManager.resolveContentProvider(authority, 0)?.packageName
    trusted(context, expectedPackage, resolved)
  }.getOrDefault(false)

  fun trustedActivity(context: Context, intent: Intent, requireLinkPermission: Boolean = true): Boolean = runCatching {
    val found = context.packageManager.queryIntentActivities(intent, PackageManager.MATCH_DEFAULT_ONLY).map { Found(it.activityInfo.packageName, it.activityInfo.permission) }
    trustedTarget(context, intentTarget(intent.component?.packageName, intent.`package`, found, requireLinkPermission))
  }.getOrDefault(false)

  fun trustedReceiver(context: Context, intent: Intent): Boolean = runCatching {
    val found = context.packageManager.queryBroadcastReceivers(intent, 0).map { Found(it.activityInfo.packageName, it.activityInfo.permission) }
    trustedTarget(context, intentTarget(intent.component?.packageName, intent.`package`, found, requireLinkPermission = true))
  }.getOrDefault(false)

  /** An activity or receiver Android found for an intent: its package and the permission that guards it. */
  data class Found(val packageName: String, val permission: String?)

  /**
   * The package an explicit intent names and the package Android would hand it to; a found package other than the named one is
   * picked first, so a squatter that also answers is caught. Null when the intent names no package, names two different ones, or
   * (when the link permission is required) anything found is not guarded by it. Pure, so JVM tests drive it.
   */
  fun intentTarget(component: String?, pkg: String?, found: List<Found>, requireLinkPermission: Boolean): Pair<String, String?>? {
    if (requireLinkPermission && !found.all { it.permission == LINK_PERMISSION }) return null
    if (component != null && pkg != null && component != pkg) return null
    val expected = component ?: pkg ?: return null
    return expected to (found.firstOrNull { it.packageName != expected } ?: found.firstOrNull())?.packageName
  }

  /** decide, from Android's checkSignatures(this app, expected) result: only SIGNATURE_MATCH counts as signed with our key. */
  fun decideFor(expectedPackage: String, resolvedPackage: String?, signatureResult: Int): Decision =
    decide(expectedPackage, resolvedPackage, signatureResult == PackageManager.SIGNATURE_MATCH)

  private fun trustedTarget(context: Context, target: Pair<String, String?>?): Boolean = target != null && trusted(context, target.first, target.second)

  private fun trusted(context: Context, expected: String, resolved: String?): Boolean =
    decideFor(expected, resolved, context.packageManager.checkSignatures(context.packageName, expected)) == Decision.Trusted
}

object SiblingPackages {
  const val HOMENET = "app.netlens"
  const val TUNNELWALL = "com.opentunnel.open_tunnel_vpn"
  const val DEPUTY = "com.haroon.deputy"
  const val STRONGROOM = "com.haroon.strongroom"
  const val INFLOW = "com.haroon.inflow"
  const val NEXUS = "com.haroon.pdfeditor"
  const val CLIPBOARD = "com.haroon.clipboard"
  const val HALO = "com.haroon.halo"
  const val DESIGN_EDITOR = "com.haroon.designeditor"
  const val AI_HUB = "com.haroon.aihub"

  val ALL: Map<String, String> = mapOf(
    "netlens" to HOMENET,
    "open-tunnel" to TUNNELWALL,
    "deputy" to DEPUTY,
    "strongroom" to STRONGROOM,
    "inflow" to INFLOW,
    "pdf-editor" to NEXUS,
    "clipboard" to CLIPBOARD,
    "halo" to HALO,
    "design-editor" to DESIGN_EDITOR,
    "ai-hub" to AI_HUB,
  )
}
