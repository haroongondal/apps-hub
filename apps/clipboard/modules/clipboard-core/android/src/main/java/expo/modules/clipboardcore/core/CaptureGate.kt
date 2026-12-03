package expo.modules.clipboardcore.core

object CaptureGate {
  // A deleted clip stays dismissed only against the open-the-app read; a copy event is deliberate, so it saves again.
  // [claimed]: this capture already took [fingerprint] as the last one before a slow read (an image), so its own claim is not a repeat.
  // [dismissedHidden]: a deleted hidden clip, remembered in memory only (see [forget]).
  fun skip(via: String, fingerprint: Int, last: Int?, dismissed: Int?, claimed: Boolean = false, dismissedHidden: Int? = null): Boolean =
    (!claimed && fingerprint == last) || (via == "app" && (fingerprint == dismissed || fingerprint == dismissedHidden))

  /** What deleting the newest clip remembers: [disk] goes to prefs, [memory] stays in this process. */
  data class Forgotten(val disk: Int?, val memory: Int?)

  /**
   * A clip with text is remembered on disk by its text's hash. A hidden clip (a one-time code or a password) has no text and must leave no hash
   * on disk, so it is remembered in memory by the fingerprint this process saved it with ([last]); deleting it used to clear that, and the
   * next app open saved the same code or password again while it was still on the clipboard. After a restart nothing is remembered.
   */
  fun forget(newestText: String?, last: Int?): Forgotten =
    if (newestText != null) Forgotten(newestText.hashCode(), null) else Forgotten(null, last)
}
