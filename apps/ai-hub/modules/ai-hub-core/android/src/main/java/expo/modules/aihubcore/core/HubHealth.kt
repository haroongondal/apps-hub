package expo.modules.aihubcore.core

/**
 * AI hub's row in the app health share (appHealthShare('ai-hub')); HubHealthTest binds it to the contract fixture.
 * The row holds no key data and no counts: accessibility and listener are null (the hub uses neither) and ai_source is
 * always none (the hub is the source, it does not call itself).
 */
object HubHealth {
  const val AUTHORITY = "com.haroon.aihub.applink"
  const val PATH = "health"
  const val APP_ID = "ai-hub"
  internal val COLUMNS = arrayOf("app_id", "accessibility", "listener", "ai_source", "last_seen_at")
  internal const val MAX_ROWS = 1

  /** A served call refreshes the heartbeat at most this often, so a busy queue does not rewrite it on every call. */
  const val BEAT_EVERY_MS = 60_000L

  fun row(lastSeenAt: Long?): Array<Any?> = arrayOf(APP_ID, null, null, "none", lastSeenAt?.takeIf { it > 0 })

  /** Whether to write the heartbeat now. `force` is for opening the hub; a clock that went backwards also rewrites. */
  fun shouldBeat(now: Long, last: Long?, force: Boolean): Boolean =
    force || last == null || now < last || now - last >= BEAT_EVERY_MS
}
