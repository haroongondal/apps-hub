package expo.modules.aihubcore.android

import android.content.Context
import android.database.Cursor
import android.net.Uri
import expo.modules.aihubcore.applink.AppLinkTarget
import expo.modules.aihubcore.applink.SiblingPackages
import expo.modules.aihubcore.core.InflowShares
import kotlin.concurrent.thread
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.withTimeoutOrNull

/** One read from Inflow. The rows go to the card and are kept nowhere. */
object InflowReader {
  // Android may have to start Inflow first.
  private const val TIMEOUT_MS = 8_000L
  private val NO_ANSWER = mapOf("status" to "no_answer")

  suspend fun read(context: Context, path: String, from: Long, to: Long): Map<String, Any?> {
    val uri = InflowShares.uri(path, from, to) ?: return NO_ANSWER
    val answer = CompletableDeferred<Map<String, Any?>>()
    // Another app's provider can't be interrupted, so it gets a thread of its own and a late answer is dropped.
    thread(isDaemon = true, name = "jarvis-inflow") { answer.complete(runCatching { query(context, uri) }.getOrDefault(NO_ANSWER)) }
    return withTimeoutOrNull(TIMEOUT_MS) { answer.await() } ?: NO_ANSWER
  }

  private fun query(context: Context, uri: String): Map<String, Any?> {
    if (!AppLinkTarget.trustedProvider(context, InflowShares.AUTHORITY, SiblingPackages.INFLOW)) return mapOf("status" to "not_installed")
    return context.contentResolver.query(Uri.parse(uri), null, null, null, null)?.use { c ->
      val rows = ArrayList<List<Any?>>()
      while (rows.size < InflowShares.READ_ROWS && c.moveToNext()) rows += (0 until c.columnCount).map { cell(c, it) }
      mapOf("status" to "rows", "columns" to c.columnNames.toList(), "rows" to rows)
    } ?: NO_ANSWER
  }

  // Numbers cross to JavaScript as doubles; the card refuses one that is not whole.
  private fun cell(c: Cursor, i: Int): Any? = when (c.getType(i)) {
    Cursor.FIELD_TYPE_NULL -> null
    Cursor.FIELD_TYPE_STRING -> c.getString(i)
    else -> c.getDouble(i)
  }
}
