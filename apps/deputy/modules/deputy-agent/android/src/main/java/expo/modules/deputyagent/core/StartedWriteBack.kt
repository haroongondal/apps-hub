package expo.modules.deputyagent.core

/**
 * Tells the app that proposed a task, by its own reference, that the owner started it (Inflow: the suggestion id of a bill, state `started`).
 * Only a run that really started writes; a cancelled or saved draft, a proposal without a reference and an Inflow that is missing or not
 * the Store-signed one write nothing. `trusted` is asked first and `write` is never called without a yes.
 */
object StartedWriteBack {
  const val STATE = "started"
  const val INFLOW = "com.haroon.inflow"

  /** True when the write was made. */
  fun afterStart(started: Boolean, callerPkg: String?, ref: Long?, trusted: () -> Boolean, write: (id: Long, state: String) -> Unit): Boolean {
    if (!started || ref == null || ref < 0) return false
    if (callerPkg != INFLOW) return false // another app's ref (HomeNet, Nexus, Design Editor use `ref` for their own ids) must never move an Inflow suggestion
    if (!trusted()) return false
    return runCatching { write(ref, STATE) }.isSuccess
  }
}
