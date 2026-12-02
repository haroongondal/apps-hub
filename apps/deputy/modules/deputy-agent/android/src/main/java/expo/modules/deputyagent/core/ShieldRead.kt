package expo.modules.deputyagent.core

import java.util.concurrent.Callable
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/**
 * "This Wi-Fi isn't trusted": TunnelWall's shield share (packages/open-tunnel-core/src/shield-share.ts), read only while a
 * payment screen is shown. It only informs: any refusal, missing provider, timeout or bad row is "no line", and nothing waits on it.
 * Inflow and Deputy keep the same copy (only the package line differs); open-tunnel-core's shield-share.test.ts fails on drift.
 */
object ShieldRead {
  const val AUTHORITY = "com.haroon.opentunnel.applink"
  const val URI = "content://$AUTHORITY/shield"
  const val TIMEOUT_MS = 2_000L
  const val LINE = "This Wi-Fi isn't trusted"
  val COLUMNS = listOf("on", "untrusted_now", "since")
  const val MAX_ROWS = 1

  /** True only for one valid row that says Shields is on and the network is not trusted. */
  fun untrusted(columns: List<String>, rows: List<List<Any?>>): Boolean {
    if (rows.size != MAX_ROWS || columns.toSet() != COLUMNS.toSet() || columns.size != COLUMNS.size) return false
    val row = rows[0]
    if (row.size != columns.size) return false
    fun long(name: String): Long? = when (val v = row[columns.indexOf(name)]) { is Long -> v; is Int -> v.toLong(); else -> null }
    val on = long("on") ?: return false
    val untrusted = long("untrusted_now") ?: return false
    val since = long("since") ?: return false
    if (on !in 0L..1L || untrusted !in 0L..1L || since < 0) return false
    return on == 1L && untrusted == 1L
  }

  /**
   * Asks [trusted] (AppLinkTarget.trustedProvider in the glue) before [query], both off the caller's thread and inside one
   * deadline. [query] is never called when [trusted] says no or throws; a late or failed answer is false.
   */
  fun read(trusted: () -> Boolean, query: () -> Pair<List<String>, List<List<Any?>>>?, timeoutMs: Long = TIMEOUT_MS): Boolean {
    val pool = Executors.newSingleThreadExecutor { r -> Thread(r, "shield-read").apply { isDaemon = true } }
    try {
      val job = pool.submit(Callable { if (runCatching(trusted).getOrDefault(false)) query() else null })
      val table = runCatching { job.get(timeoutMs, TimeUnit.MILLISECONDS) }.getOrNull() ?: return false
      return runCatching { untrusted(table.first, table.second) }.getOrDefault(false)
    } finally {
      pool.shutdownNow()
    }
  }
}
