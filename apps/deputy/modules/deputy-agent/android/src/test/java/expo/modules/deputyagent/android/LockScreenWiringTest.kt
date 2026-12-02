package expo.modules.deputyagent.android

import java.io.File
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The running step ("Step 2: type <message> to <name>"), the gate's action, the finished summary and a skipped task's name are
 * personal. VISIBILITY_PRIVATE (the default) hides them on a secure lock screen only when the owner has turned off "Show
 * sensitive content", which Android shows by default; only a channel created with lockscreenVisibility PRIVATE forces the
 * public version, and Android fixes that field when a channel is first made, so the channels move to new ids.
 */
class LockScreenWiringTest {
  private val t = File("src/main/java/expo/modules/deputyagent/android/Notifier.kt").also { assertTrue("Notifier.kt not found from ${File(".").absoluteFile}", it.isFile) }
    .readLines().filterNot { it.trimStart().startsWith("//") }.joinToString("\n")

  private fun id(name: String) = Regex("const val $name = \"([^\"]+)\"").find(t)?.groupValues?.get(1) ?: error("no $name")

  @Test fun everyChannelIsCreatedLockedUnderANewIdAndTheOldOneGoes() {
    for ((name, old) in mapOf("APPROVALS" to "deputy-approvals", "RUN" to "deputy-run", "SCHEDULES" to "deputy-schedules")) {
      assertTrue("$name must not reuse \"$old\", whose lock-screen visibility is fixed", id(name) != old)
      assertTrue("$name: the old channel is named for deletion", t.contains("$name to \"$old\""))
    }
    val channels = t.substringAfter("fun channels(").substringBefore("fun run(")
    assertTrue(channels, channels.contains("lockscreenVisibility = Notification.VISIBILITY_PRIVATE"))
    assertTrue(channels, channels.contains("deleteNotificationChannel(old)"))
    assertTrue("an old channel the owner turned off stays off", channels.contains("IMPORTANCE_NONE"))
    assertFalse(t.contains("VISIBILITY_PUBLIC"))
  }
}
