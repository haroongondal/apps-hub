package expo.modules.placereminders.android

import java.io.File
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * A place reminder shows the item's title. VISIBILITY_PRIVATE hides it on a secure lock screen only when the owner has turned
 * off "Show sensitive content", which Android shows by default, and with no public version a hidden one says nothing useful.
 * A channel created with lockscreenVisibility PRIVATE forces the public version "Reminder"; Android fixes that field when a
 * channel is first made, so the channel moves to a new id. Source text, as the glue needs a device.
 */
class NoticesLockScreenTest {
  private val t = File("src/main/java/expo/modules/placereminders/android/Notices.kt").also { assertTrue("not found from ${File(".").absoluteFile}", it.isFile) }
    .readLines().filterNot { it.trimStart().startsWith("//") }.joinToString("\n")

  @Test fun theTitleStaysOffTheLockScreenWhateverTheOwnersSetting() {
    val id = Regex("private const val CHANNEL = \"([^\"]+)\"").find(t)!!.groupValues[1]
    assertTrue("the old id \"place-reminders\" has its lock-screen visibility fixed", id != "place-reminders")
    assertTrue(t.contains("lockscreenVisibility = Notification.VISIBILITY_PRIVATE"))
    assertTrue(t.contains("deleteNotificationChannel(OLD_CHANNEL)") && t.contains("private const val OLD_CHANNEL = \"place-reminders\""))
    assertTrue("an old channel the owner turned off stays off", t.contains("IMPORTANCE_NONE"))
    val public = t.substringAfter("val public = ").substringBefore(".build()")
    assertTrue(public, public.contains(".setContentTitle(\"Reminder\")") && !public.contains("title)") && !public.contains("setContentText"))
    assertTrue(t.contains(".setPublicVersion(public)"))
  }
}
