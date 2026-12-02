package expo.modules.deputyagent.core

/**
 * What Deputy's notifications may show on a secure lock screen. Task text, steps, the gate's action and summaries are personal,
 * and Android shows a private notification's full content there unless the owner turned off "Show sensitive content" (on by
 * default). So the running notification carries no step text, and the gate, finished and skipped ones are secret: approving
 * needs an unlocked phone, where the owner sees what they approve. Values are Notification.VISIBILITY_*, copied so this stays plain JVM.
 */
enum class DeputyNotice { RUN, GATE, FINISHED, SKIPPED }

object LockScreenNotice {
  const val SECRET = -1
  const val PRIVATE = 0
  const val RUN_TITLE = "Deputy is working on a task"

  fun visibility(n: DeputyNotice): Int = when (n) {
    DeputyNotice.RUN -> PRIVATE
    DeputyNotice.GATE, DeputyNotice.FINISHED, DeputyNotice.SKIPPED -> SECRET
  }
}
