package expo.modules.opentunnelnative

import android.content.Context
import android.database.Cursor
import android.net.Uri
import android.os.CancellationSignal
import expo.modules.opentunnelnative.applink.AppLinkTarget
import expo.modules.opentunnelnative.applink.SiblingPackages
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/** Reads HomeNet's home_now row for "Trust my home Wi-Fi as HomeNet sees it": trusted provider first, 2 s at most, null on anything else. */
object HomeNowLink {
  private val queries = Executors.newSingleThreadExecutor()

  fun read(context: Context): Map<String, Long>? =
    HomeNowRead.read({ AppLinkTarget.trustedProvider(context, HomeNowRead.AUTHORITY, SiblingPackages.HOMENET) }) { query(context) }

  private fun query(context: Context): Map<String, Any?>? {
    val signal = CancellationSignal()
    val job = queries.submit<Map<String, Any?>?> {
      context.contentResolver.query(Uri.parse("content://${HomeNowRead.AUTHORITY}/${HomeNowRead.PATH}"), null, null, null, null, signal)
        ?.use { cur -> if (cur.moveToFirst()) row(cur) else null }
    }
    return try {
      job.get(HomeNowRead.TIMEOUT_MS, TimeUnit.MILLISECONDS)
    } catch (e: Exception) {
      signal.cancel()
      job.cancel(true)
      null
    }
  }

  private fun row(c: Cursor): Map<String, Any?> = buildMap {
    for (name in HomeNowRead.COLUMNS) {
      val i = c.getColumnIndex(name)
      put(name, if (i >= 0 && c.getType(i) == Cursor.FIELD_TYPE_INTEGER) c.getLong(i) else null)
    }
  }
}
