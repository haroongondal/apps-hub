package expo.modules.netlenscore

// Pure (no Android imports) so the JVM harness can run HomeNowTest.

/**
 * The home_now share (HOME_NOW_SHARE in packages/core/src/home-shares.ts; HomeNowTest binds it to the fixtures).
 *
 * HomeNet's own home check (gateway address AND the router's pinned UPnP ID, no location) writes a [Check] when the
 * app opens, when a background check runs and when a Wi-Fi network comes up. The provider only reads it: no network
 * I/O in a query. It answers 1 only while both switches are on, a home is saved and is the one checked, the check is
 * at most [MAX_AGE_MS] old and not in the future, and the very Wi-Fi connection that answered is still up (its network
 * handle: a reconnect or another Wi-Fi gets a new one). Anything else is 0. No name, address, gateway or ID leaves.
 */
object HomeNow {
  const val PATH = "home_now"
  val COLUMNS = arrayOf("on_home", "since", "checked_at")
  const val LIMIT = 1
  /** Twice the 15-minute background check; fixtures/home-now.rules.json holds the same number for TunnelWall. */
  const val MAX_AGE_MS = 30 * 60_000L

  /** One check. [networkHandle] is the matched Wi-Fi connection's handle, 0 when the home did not answer. */
  data class Check(val homeId: String, val onHome: Boolean, val networkHandle: Long, val checkedAt: Long, val since: Long)

  /** The share is served only while 'Share with my other Haroon apps' and 'Tell my other apps when I'm on my home Wi-Fi' are both on. */
  fun served(share: Boolean, homeNow: Boolean): Boolean = share && homeNow

  enum class Wake { ARM, DISARM }

  /**
   * Whether HomeNet asks Android to wake it when a Wi-Fi comes up: only with a saved home and both switches on. Anything
   * else unregisters, so a default install is never started by a Wi-Fi change.
   */
  fun wake(homeSaved: Boolean, share: Boolean, homeNow: Boolean): Wake =
    if (homeSaved && served(share, homeNow)) Wake.ARM else Wake.DISARM

  /** Folds a new check into the stored one: since moves only when the answer or the matched connection changes. */
  fun record(prev: Check?, homeId: String, networkHandle: Long?, now: Long): Check {
    val handle = networkHandle?.takeIf { it != 0L } ?: 0L
    val on = handle != 0L
    val same = prev != null && prev.homeId == homeId && prev.onHome == on && prev.networkHandle == handle && now >= prev.since
    return Check(homeId, on, handle, now, if (same) prev!!.since else now)
  }

  /** 1 only for a fresh check of this home whose connection is still up; [connected] asks Android (no network I/O). */
  fun onHome(homeId: String?, check: Check?, now: Long, connected: (Long) -> Boolean): Boolean {
    if (homeId == null || check == null || check.homeId != homeId || !check.onHome || check.networkHandle == 0L) return false
    if (now < check.checkedAt || now - check.checkedAt > MAX_AGE_MS) return false
    return runCatching { connected(check.networkHandle) }.getOrDefault(false)
  }

  /** A Wi-Fi wake-up right after a check (Android sends one at once when HomeNet re-arms it) needs no second router fetch. */
  const val SOON_SKIP_MS = 10_000L

  /** True when [check] said home at most [SOON_SKIP_MS] ago and that connection is still up. */
  fun justConfirmed(check: Check?, now: Long, connected: (Long) -> Boolean): Boolean {
    if (check == null || !check.onHome || check.networkHandle == 0L) return false
    if (now < check.checkedAt || now - check.checkedAt > SOON_SKIP_MS) return false
    return runCatching { connected(check.networkHandle) }.getOrDefault(false)
  }

  /** Empty while a switch is off or no home is saved; else one row {on_home, since, checked_at}. since and checked_at are 0 when unknown. */
  fun rows(share: Boolean, homeNow: Boolean, homeId: String?, check: Check?, now: Long, connected: (Long) -> Boolean): List<Array<Any>> {
    if (!served(share, homeNow) || homeId == null) return emptyList()
    val mine = check?.takeIf { it.homeId == homeId }
    val on = onHome(homeId, mine, now, connected)
    val since = when {
      on -> mine!!.since
      mine != null && !mine.onHome && now >= mine.checkedAt -> mine.since
      else -> 0L
    }
    return listOf(arrayOf(if (on) 1 else 0, since, mine?.checkedAt ?: 0L))
  }
}
