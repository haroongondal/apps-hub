package expo.modules.netlenscore

/** The automatic connection checks: pure rules, no Android, so they run in JVM tests. */
object LinkRules {
  const val PROBES = 20
  /** Three days of checks, one every 15 minutes. */
  const val KEEP = 288
  /** Checks Android runs in the background are few and short, so only a clear loss counts, not one or two stray probes. */
  const val BAD_LOSS_PCT = 20
  const val ALERT_GAP_MS = 60 * 60 * 1000L

  enum class Problem { NONE, WIFI, INTERNET, DOWN }

  data class Hop(val avgMs: Int?, val lossPct: Int)

  /** [router] is null when no router port ever answered: it may only be ignoring the probes, so nothing is concluded from it. */
  data class Sample(
    val at: Long,
    val router: Hop?,
    val internet: Hop,
    val signalDbm: Int?,
    val channel: Int?,
  )

  data class State(
    val gatewayIp: String? = null,
    val samples: List<Sample> = emptyList(),
    val alerted: Problem = Problem.NONE,
    val lastAlertAt: Long = 0L,
  ) {
    val on: Boolean get() = gatewayIp != null
  }

  /** Same rule as computeHopMetrics (ping-engine.ts): a port that never answered, where another port did, is not counted. */
  fun hop(results: List<TcpProbeResult>): Hop {
    val answered = results.filter { TcpProbe.isReachable(it.outcome) && it.elapsedMs != null }
    if (answered.isEmpty()) return Hop(null, 100)
    val ports = answered.map { it.port }.toSet()
    val counted = results.count { it.port in ports }
    return Hop(answered.mapNotNull { it.elapsedMs }.average().toInt(), (counted - answered.size) * 100 / counted)
  }

  /** Two servers: the better one speaks for the internet, so one server's own trouble is never an outage. */
  fun best(a: Hop, b: Hop): Hop = listOf(a, b).minWith(compareBy({ it.lossPct }, { it.avgMs ?: Int.MAX_VALUE }))

  /**
   * An outage is only claimed while the router answers. When nothing answers at all, Android may be holding back
   * HomeNet's own traffic (battery or data saver), so that check is saved but never alerts.
   */
  fun problem(s: Sample): Problem = when {
    s.router == null -> Problem.NONE
    s.router.lossPct >= BAD_LOSS_PCT -> Problem.WIFI
    s.internet.lossPct >= 100 -> Problem.DOWN
    s.internet.lossPct >= BAD_LOSS_PCT -> Problem.INTERNET
    else -> Problem.NONE
  }

  /** Saves the check; the second value is the problem to notify about, or null. One notification per bad spell, at most one an hour. */
  fun after(state: State, s: Sample): Pair<State, Problem?> {
    if (!state.on) return state to null
    val found = problem(s)
    val saved = state.copy(samples = (state.samples + s).takeLast(KEEP))
    if (found == Problem.NONE) return saved.copy(alerted = Problem.NONE) to null
    val due = state.alerted == Problem.NONE && (s.at - state.lastAlertAt !in 0 until ALERT_GAP_MS)
    return if (due) saved.copy(alerted = found, lastAlertAt = s.at) to found else saved to null
  }

  fun channel(frequencyMhz: Int): Int? = when (frequencyMhz) {
    2484 -> 14
    in 2412..2472 -> (frequencyMhz - 2407) / 5
    in 5160..5885 -> (frequencyMhz - 5000) / 5
    in 5955..7115 -> (frequencyMhz - 5950) / 5
    else -> null
  }

  /** Android reports -127 when it has no reading. */
  fun signal(rssi: Int): Int? = rssi.takeIf { it in -126..0 }
}
