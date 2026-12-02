package expo.modules.netlenscore

import java.io.File
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The new-device notice names the device as the router knows it ("New device: alis-iphone") and the Wi-Fi it joined.
 * VISIBILITY_PRIVATE hides that on a secure lock screen only when the owner has turned off "Show sensitive content", which
 * Android shows by default; a channel created with lockscreenVisibility PRIVATE forces the public version. Android fixes that
 * field when a channel is first made, so the channel moves to a new id. Source text, as the glue needs a device.
 */
class NewDeviceLockScreenTest {
  private val t = File("src/main/java/expo/modules/netlenscore/HomeWatchWork.kt").also { assertTrue("not found from ${File(".").absoluteFile}", it.isFile) }
    .readLines().filterNot { it.trimStart().startsWith("//") }.joinToString("\n")

  @Test fun theNewDeviceChannelIsCreatedLockedUnderANewId() {
    val id = Regex("private const val CHANNEL = \"([^\"]+)\"").find(t)!!.groupValues[1]
    assertTrue("the old id \"homenet-new-devices\" has its lock-screen visibility fixed", id != "homenet-new-devices")
    val notify = t.substringAfter("private fun notifyNewDevice(").substringBefore("val id = notificationId(")
    assertTrue(notify, notify.contains("lockscreenVisibility = Notification.VISIBILITY_PRIVATE"))
    assertTrue("the old channel is deleted", notify.contains("deleteNotificationChannel(OLD_CHANNEL)"))
    assertTrue("an old channel the owner turned off stays off", notify.contains("IMPORTANCE_NONE"))
    assertTrue(t.contains("private const val OLD_CHANNEL = \"homenet-new-devices\""))
    assertTrue(t.contains(".setVisibility(Notification.VISIBILITY_PRIVATE)") && t.contains(".setPublicVersion(public)"))
  }
}
