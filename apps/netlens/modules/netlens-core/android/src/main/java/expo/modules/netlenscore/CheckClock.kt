package expo.modules.netlenscore

// Pure (no Android imports) so the JVM harness can run CheckClockTest.

/**
 * The two clocks the background checks keep. `heartbeatAt` is the health row's last_seen_at: the app opening moves it
 * and so does a worker run. `lastCheckAt` is written only by a worker run, so "Last check ran" cannot be fooled by the owner opening the app.
 */
object CheckClock {
  data class Stamps(val heartbeatAt: Long = 0L, val lastCheckAt: Long = 0L)

  fun appOpened(prev: Stamps, now: Long): Stamps = prev.copy(heartbeatAt = now)

  fun workerRan(prev: Stamps, now: Long): Stamps = Stamps(heartbeatAt = now, lastCheckAt = now)

  /** Null when no worker has run yet. */
  fun lastCheck(stamps: Stamps): Long? = stamps.lastCheckAt.takeIf { it > 0L }
}
