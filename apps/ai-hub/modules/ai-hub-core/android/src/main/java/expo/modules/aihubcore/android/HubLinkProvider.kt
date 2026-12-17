package expo.modules.aihubcore.android

import android.content.ContentProvider
import android.content.ContentValues
import android.content.Context
import android.database.Cursor
import android.database.MatrixCursor
import android.net.Uri
import expo.modules.aihubcore.applink.AppLinkCaller
import expo.modules.aihubcore.core.HubHealth

/** The hub's one share: its health row for the Store. Read-only; a query never writes, not even the heartbeat. */
class HubLinkProvider : ContentProvider() {
  override fun onCreate() = true

  override fun query(uri: Uri, projection: Array<String>?, selection: String?, selectionArgs: Array<String>?, sortOrder: String?): Cursor {
    val c = context ?: throw SecurityException("Not a signed sibling app")
    if (!AppLinkCaller.allowed(c)) throw SecurityException("Not a signed sibling app")
    if (uri.authority != HubHealth.AUTHORITY || uri.pathSegments != listOf(HubHealth.PATH)) throw IllegalArgumentException("Unknown share")
    val row = HubHealth.row(Heartbeat.lastSeenAt(c))
    return MatrixCursor(HubHealth.COLUMNS).apply { addRow(row) }
  }

  override fun insert(uri: Uri, values: ContentValues?): Uri = throw UnsupportedOperationException("Read-only")
  override fun update(uri: Uri, values: ContentValues?, selection: String?, selectionArgs: Array<String>?): Int = throw UnsupportedOperationException("Read-only")
  override fun delete(uri: Uri, selection: String?, selectionArgs: Array<String>?): Int = throw UnsupportedOperationException("Read-only")
  override fun getType(uri: Uri): String? = null
}

/** When the hub last ran (epoch ms): written when the hub opens and when it serves a call, read by the health row. */
object Heartbeat {
  private const val FILE = "applink"
  private const val KEY = "last_seen_at"

  // shortcut: a failed write is dropped, so the row shows an older time; nothing else depends on it.
  fun beat(ctx: Context, force: Boolean = false) {
    runCatching {
      val prefs = ctx.getSharedPreferences(FILE, Context.MODE_PRIVATE)
      val now = System.currentTimeMillis()
      val last = if (prefs.contains(KEY)) prefs.getLong(KEY, 0L) else null
      if (HubHealth.shouldBeat(now, last, force)) prefs.edit().putLong(KEY, now).apply()
    }
  }

  fun lastSeenAt(ctx: Context): Long? =
    ctx.getSharedPreferences(FILE, Context.MODE_PRIVATE).let { if (it.contains(KEY)) it.getLong(KEY, 0L) else null }
}
