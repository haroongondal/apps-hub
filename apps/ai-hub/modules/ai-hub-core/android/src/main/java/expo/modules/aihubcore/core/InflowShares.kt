package expo.modules.aihubcore.core

/** The two lists Inflow has for Jarvis (packages/autopilot-contract/fixtures/jarvis.json). What comes back is checked in src/jarvis/inflow.ts. */
object InflowShares {
  const val AUTHORITY = "com.haroon.inflow.autopilot"
  val PATHS = setOf("money_total", "coming_up")

  /** More than either list may hold, so one that is too long is seen as that and not quietly cut to size. */
  const val READ_ROWS = 201
  private const val MAX_SAFE_LONG = 9_007_199_254_740_991L

  /** Null for any other list, or a range Inflow would refuse. */
  fun uri(path: String, from: Long, to: Long): String? =
    if (path in PATHS && from in 0 until to && to <= MAX_SAFE_LONG) "content://$AUTHORITY/$path/$from/$to" else null
}
