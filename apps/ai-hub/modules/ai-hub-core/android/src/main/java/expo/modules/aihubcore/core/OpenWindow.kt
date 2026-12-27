package expo.modules.aihubcore.core

// Keeps the hub in the foreground while a request is open. `enter` is false when Android refuses, which fails nothing: the work runs either way
// and the next request asks again. One lock around both calls, so a late `leave` can't land after a newer `enter`.
class OpenWindow(private val open: () -> Boolean, private val enter: () -> Boolean, private val leave: () -> Unit) {
  private var inFront = false

  @Synchronized
  fun update() {
    val need = open()
    if (need && !inFront) {
      inFront = enter()
    } else if (!need && inFront) {
      inFront = false
      leave()
    }
  }
}
