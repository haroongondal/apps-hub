package expo.modules.clipboardcore.core

object CaptureGate {
  // A deleted clip stays dismissed only against the open-the-app read; a copy event is deliberate, so it saves again.
  // [claimed]: this capture already took [fingerprint] as the last one before a slow read (an image), so its own claim is not a repeat.
  fun skip(via: String, fingerprint: Int, last: Int?, dismissed: Int?, claimed: Boolean = false): Boolean =
    (!claimed && fingerprint == last) || (via == "app" && fingerprint == dismissed)
}
