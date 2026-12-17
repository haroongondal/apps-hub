package expo.modules.opentunnelnative

// Pure (no Android imports) so the JVM harness can run HomeNowReadTest.

/**
 * Reading HomeNet's home_now share (HOME_NOW_READ in packages/open-tunnel-core/src/home-now.ts). The decision itself is in
 * TS (homeTrusted); this side only makes sure an untrusted provider is never queried and that at most one row of the three
 * known columns, as whole numbers, reaches JS. Anything else is no answer.
 */
object HomeNowRead {
  const val AUTHORITY = "com.haroon.netlens.applink"
  const val PATH = "home_now"
  val COLUMNS = listOf("on_home", "since", "checked_at")
  const val TIMEOUT_MS = 2_000L

  /** Null unless [trusted] says yes and the query gives a first row with all three columns as numbers. */
  fun read(trusted: () -> Boolean, query: () -> Map<String, Any?>?): Map<String, Long>? {
    if (!runCatching(trusted).getOrDefault(false)) return null
    val row = runCatching(query).getOrNull() ?: return null
    val out = COLUMNS.associateWith { (row[it] as? Number)?.toLong() ?: return null }
    return out
  }
}
