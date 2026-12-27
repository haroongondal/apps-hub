package expo.modules.haloengine.core

/** Which of the app's screens may free React Native, which they all share: only the newest one, and only when it is closed for good. Main thread only. */
class ScreenTurns {
  private var newest = 0

  fun opened(): Int = ++newest

  fun mayFree(turn: Int, finishing: Boolean): Boolean = finishing && turn == newest
}
