package expo.modules.clipboardcore.core

object CaptureGate {
  // The same clip twice in a row is one clip. A deleted clip is kept away by its copy time instead (CapturePolicy.appOpenAllows).
  // [claimed]: this capture already took [fingerprint] as the last one before a slow read (an image), so its own claim is not a repeat.
  fun skip(fingerprint: Int, last: Int?, claimed: Boolean = false): Boolean = !claimed && fingerprint == last
}
