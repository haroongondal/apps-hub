package expo.modules.deputyagent.android

import android.content.Context
import android.database.Cursor
import android.net.Uri
import expo.modules.deputyagent.applink.AppLinkTarget
import expo.modules.deputyagent.applink.SiblingPackages
import expo.modules.deputyagent.core.ShieldRead

/** The OK screen's "This Wi-Fi isn't trusted" line for a payment: TunnelWall's shield, read only when the screen asks. AppLinkTarget first. */
object ShieldWifi {
  fun untrusted(context: Context): Boolean = runCatching {
    ShieldRead.read(
      { AppLinkTarget.trustedProvider(context, ShieldRead.AUTHORITY, SiblingPackages.TUNNELWALL) },
      { query(context) },
    )
  }.getOrDefault(false)

  // One row more than the share allows, so ShieldRead sees a provider that sends too many.
  private fun query(context: Context): Pair<List<String>, List<List<Any?>>>? =
    context.contentResolver.query(Uri.parse(ShieldRead.URI), null, null, null, null)?.use { c ->
      val rows = ArrayList<List<Any?>>()
      while (rows.size <= ShieldRead.MAX_ROWS && c.moveToNext()) {
        rows += (0 until c.columnCount).map { i -> if (c.getType(i) == Cursor.FIELD_TYPE_INTEGER) c.getLong(i) else null }
      }
      c.columnNames.toList() to rows
    }
}
