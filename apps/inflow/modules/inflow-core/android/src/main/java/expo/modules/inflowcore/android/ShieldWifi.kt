package expo.modules.inflowcore.android

import android.content.Context
import expo.modules.inflowcore.applink.AppLinkTarget
import expo.modules.inflowcore.applink.SiblingPackages
import expo.modules.inflowcore.core.ShieldRead

/** Pay with Deputy's "This Wi-Fi isn't trusted" line: TunnelWall's shield, read only when the screen asks. AppLinkTarget first, then the briefing's resolver. */
object ShieldWifi {
  fun untrusted(context: Context): Boolean = runCatching {
    ShieldRead.read(
      { AppLinkTarget.trustedProvider(context, ShieldRead.AUTHORITY, SiblingPackages.TUNNELWALL) },
      { AndroidLinkResolver(context.contentResolver).query(ShieldRead.URI)?.let { it.columns to it.rows } },
    )
  }.getOrDefault(false)
}
