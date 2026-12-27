package expo.modules.clipboardcore.core

/**
 * One read of the clipboard under a window that holds the focus. [run] is called again and again (on focus, then by timers) until [read] answers
 * or the last call; then the window goes through [close] and [then] gets the answer.
 */
class FocusRead(private val read: () -> Boolean?, private val close: () -> Unit, private val then: (Boolean?) -> Unit) {
  private var done = false

  fun run(last: Boolean) {
    if (done) return
    var answer: Boolean? = null
    try {
      done = true
      answer = read()
      done = answer != null || last
    } finally {
      // Also when the read throws: a window left behind would keep the focus, and every later read would wait for it.
      if (done) close()
    }
    if (done) then(answer)
  }
}
