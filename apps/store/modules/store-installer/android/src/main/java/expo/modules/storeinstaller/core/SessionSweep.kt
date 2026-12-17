package expo.modules.storeinstaller

/** Which of the Store's own PackageInstaller sessions to abandon at start. No Android imports. */
object SessionSweep {
  /** One of `mySessions`: `committed` is null when Android cannot say (before API 29). */
  data class Info(val id: Int, val packageName: String?, val committed: Boolean?)

  /**
   * A session left open by a crash between createSession and commit holds a staged APK until Android expires it days later.
   * Abandon only sessions known to be uncommitted whose package has no install job running (a running job may be writing
   * one now). A committed session is kept: it may be waiting for the owner's tap on "Finish installing". A session with no
   * package is abandoned only while no install job runs at all.
   */
  fun toAbandon(sessions: List<Info>, busyPackages: Set<String>): List<Int> =
    sessions.filter { s ->
      s.committed == false && (if (s.packageName == null) busyPackages.isEmpty() else s.packageName !in busyPackages)
    }.map { it.id }
}
