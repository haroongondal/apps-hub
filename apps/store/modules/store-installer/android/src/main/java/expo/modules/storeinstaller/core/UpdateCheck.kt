package expo.modules.storeinstaller

/** The background update check's network rules. No Android imports. */
object UpdateCheck {
  /** Without these HttpURLConnection waits forever, and a stalled read holds the worker's thread and radio past WorkManager's stop. */
  const val CONNECT_MS = 15_000
  const val READ_MS = 30_000

  enum class Next { READ, RETRY, WAIT }

  /**
   * After the manifest's status: read a 200; retry soon only on an answer that can change in minutes (timeout, rate limit, a server
   * error). Anything else (a refused or expired token, a missing file) gives the same answer on every retry, so the check waits for
   * its next period instead of waking the phone on WorkManager's backoff.
   */
  fun afterStatus(code: Int): Next = when {
    code == 200 -> Next.READ
    code == 408 || code == 429 || code in 500..599 -> Next.RETRY
    else -> Next.WAIT
  }
}
