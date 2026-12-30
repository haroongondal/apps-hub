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

/** Deputy's last reading of the owner's broker app (packages/autopilot-contract/fixtures/jarvis-broker.json), checked in src/jarvis/broker.ts. */
object BrokerShare {
  const val AUTHORITY = "com.haroon.deputy.applink"
  const val URI = "content://$AUTHORITY/broker_reading"
}

/** Whether the owner has switched Jarvis off in the other app. It is asked before the fingerprint, so only at an address that never holds a figure. */
object JarvisSwitch {
  fun uri(app: String): String? = when (app) {
    "inflow" -> InflowShares.uri("money_total", 0, 1) // the first millisecond of 1970
    "deputy" -> "${BrokerShare.URI}/0"
    else -> null
  }

  /** Only a clear "off". Anything else is asked again by the read itself, after the fingerprint. */
  fun off(reply: Map<String, Any?>): Boolean = ((reply["rows"] as? List<*>)?.singleOrNull() as? List<*>)?.firstOrNull() == "off"
}
