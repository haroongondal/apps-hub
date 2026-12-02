package expo.modules.inflowcore.android

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * A notification's VISIBILITY_PRIVATE swaps in its public version on a secure lock screen only when the owner has turned off
 * "Show sensitive content", and Android shows it by default. So "Reply to <name>", "Take <medicine>" and a report's amounts
 * reached the lock screen as they were. Only a channel created with lockscreenVisibility PRIVATE forces the public version,
 * and Android fixes that field when a channel is first created, so these channels move to new ids. Source text, as the glue needs a device.
 */
class LockScreenWiringTest {
  private val src = File("src/main/java/expo/modules/inflowcore/android")

  private fun text(name: String) = File(src, name).also { assertTrue("$name not found from ${File(".").absoluteFile}", it.isFile) }.readLines()
    .filterNot { it.trimStart().startsWith("//") || it.trimStart().startsWith("*") || it.trimStart().startsWith("/*") }.joinToString("\n")

  private fun constant(t: String, name: String): String = Regex("const val $name = \"([^\"]+)\"").find(t)?.groupValues?.get(1) ?: error("no $name")

  @Test fun theLockedChannelForcesThePublicVersionAndKeepsAnOldChannelTheOwnerTurnedOff() {
    val t = text("LockedChannel.kt")
    assertTrue(t.contains("lockscreenVisibility = Notification.VISIBILITY_PRIVATE"))
    assertTrue("an old channel the owner turned off stays off", t.contains("IMPORTANCE_NONE"))
    assertTrue("the old channel is deleted", t.contains("deleteNotificationChannel(old)"))
  }

  @Test fun everyNotificationWithPersonalTextPostsOnALockedChannelWithANewId() {
    val cases = mapOf(
      "SuggestionNotifier.kt" to mapOf("CHANNEL" to "autopilot", "CHANNEL_REPLY" to "autopilot_reply"),
      "MedicineReminders.kt" to mapOf("CHANNEL" to "medicines"),
      "ReportNotifier.kt" to mapOf("CHANNEL" to "reports"),
    )
    for ((file, channels) in cases) {
      val t = text(file)
      assertFalse("$file creates its own channel, which the owner's lock-screen setting can open", t.contains("createNotificationChannel("))
      for ((name, old) in channels) {
        val id = constant(t, name)
        assertTrue("$file: $name must not reuse the old id \"$old\", whose lock-screen visibility is fixed", id != old)
        assertTrue("$file: $name is not created locked", Regex("LockedChannel\\.ensure\\(ctx, $name, \"[^\"]+\", NotificationManager\\.IMPORTANCE_[A-Z]+, (\"$old\"|OLD_CHANNEL)\\)").containsMatchIn(t))
      }
      assertTrue("$file: every notification keeps a public version", Regex("setPublicVersion\\(public\\)").findAll(t).count() >= 1)
      assertFalse(file, t.contains("VISIBILITY_PUBLIC"))
    }
  }

  @Test fun aMedicineChannelTheOwnerTurnedOffBeforeTheMoveStillCountsAsOff() {
    val t = text("MedicineReminders.kt")
    val allowed = t.substringAfter("fun allowed(").substringBefore("fun rearm(")
    assertTrue(allowed, allowed.contains("listOf(CHANNEL, OLD_CHANNEL)") && allowed.contains("IMPORTANCE_NONE"))
    assertEquals("medicines", constant(t, "OLD_CHANNEL"))
  }
}
