package expo.modules.opentunnelnative

data class ShieldState(val on: Boolean, val untrusted: Boolean, val sinceMs: Long)

/** The shield and health shares (packages/open-tunnel-core/src/shield-share.ts); TunnelLinkProviderShareTest binds them to the fixtures. */
object ShieldLink {
  const val AUTHORITY = "com.haroon.opentunnel.applink"
  const val SHIELD_PATH = "shield"
  internal val SHIELD_COLUMNS = arrayOf("on", "untrusted_now", "since")
  internal const val SHIELD_LIMIT = 1
  const val HEALTH_PATH = "health"
  internal val HEALTH_COLUMNS = arrayOf("app_id", "accessibility", "listener", "ai_source", "last_seen_at")
  internal const val HEALTH_LIMIT = 1
  const val APP_ID = "open-tunnel"

  // Halo (red pulse), Inflow (Pay with Deputy) and Deputy (a payment's OK screen) read shield; any other signed sibling gets no row.
  // Same packages as SiblingPackages (AppLinkTarget.kt), written out so this file stays pure.
  val SHIELD_READERS = setOf("com.haroon.halo", "com.haroon.inflow", "com.haroon.deputy")

  /** The calling uid's packages: exactly one, and it is a shield reader. A shared uid or an unknown caller is refused. */
  fun shieldReader(packages: Array<String>?): Boolean = packages != null && packages.size == 1 && packages[0] in SHIELD_READERS

  data class Step(val state: ShieldState, val ping: Boolean)

  // Halo pulses only while Shields is on and the network is not trusted, so only a flip of that is worth a ping.
  fun next(prev: ShieldState?, on: Boolean, untrusted: Boolean, nowMs: Long): Step {
    val kept = on && untrusted
    val same = prev != null && prev.on == on && prev.untrusted == kept
    val state = if (same) prev!! else ShieldState(on, kept, nowMs)
    return Step(state, pulse(prev) != pulse(state))
  }

  private fun pulse(state: ShieldState?) = state?.on == true && state.untrusted

  // Without a live network watch (process died or never opened) the saved row may be stale: a network it cannot read counts as untrusted.
  fun shieldRows(state: ShieldState?, networkWatched: Boolean): List<Array<Any?>> =
    if (state?.on == true) listOf(arrayOf(1, if (state.untrusted || !networkWatched) 1 else 0, state.sinceMs)) else emptyList()

  fun healthRows(lastSeenAtMs: Long?): List<Array<Any?>> = listOf(arrayOf(APP_ID, null, null, "none", lastSeenAtMs))
}
