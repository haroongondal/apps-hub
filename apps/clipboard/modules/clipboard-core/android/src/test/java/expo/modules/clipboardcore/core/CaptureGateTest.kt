package expo.modules.clipboardcore.core

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class CaptureGateTest {
  @Test fun `the same clip twice in a row is skipped`() {
    assertTrue(CaptureGate.skip(7, last = 7))
  }

  @Test fun `different text is always saved`() {
    assertFalse(CaptureGate.skip(8, last = 7))
    assertFalse(CaptureGate.skip(7, last = null))
  }

  // An image claims its fingerprint before the slow read so the next app open does not read it again; the row made after the read
  // must not then be refused as a repeat of that same claim (every image clip was dropped this way).
  @Test fun `an image row is not refused by its own claim`() {
    assertFalse(CaptureGate.skip(7, last = 7, claimed = true))
  }
}

/** A copy is judged once: its time settles it, so deleting a clip, hidden or not, has nothing to remember. */
class CaptureGateDeletedTest {
  private val judgedAt = 1_000_000L
  private fun mayReturn(copiedAt: Long, now: Long = judgedAt + 60_000) = CapturePolicy.appOpenAllows(judgedAt, copiedAt, 0, now, emptySet())

  @Test fun `a deleted clip is not brought back by any read`() {
    assertFalse(mayReturn(judgedAt))
    assertFalse(mayReturn(judgedAt - 1))
  }

  @Test fun `a deliberate copy of a deleted clip is saved again`() {
    assertTrue(mayReturn(judgedAt + 1))
    assertFalse("nor is it a repeat", CaptureGate.skip(7, last = null))
  }
}

/**
 * The bubble opens through the same read as the app, so every rule above, the pause and the never-save list hold for both. The read needs
 * Android, so these pin its calls.
 */
class CaptureGateOpenReadTest {
  private fun source(name: String) = File("src/main/java/expo/modules/clipboardcore/$name").readText()
  private fun body(name: String, function: String) = source(name).substringAfter("fun $function(", "").substringBefore("\n  }")

  @Test fun `opening the bubble reads the clipboard before its list is drawn`() {
    assertTrue(body("android/Bubble.kt", "openPanel").contains("s.readOnOpen {"))
    assertTrue(body("android/CaptureService.kt", "readOnOpen").contains("captureOnOpen("))
    assertFalse("the list is drawn only after the read", body("android/Bubble.kt", "openPanel").contains("recentText("))
  }

  @Test fun `every read asks the copy time before the content`() {
    val read = body("android/ClipStore.kt", "read")
    val order = listOf(".primaryClipDescription?.timestamp", "?: return null", "if (!maySave(source, stamp)) return false", ".primaryClip }").map(read::indexOf)
    assertTrue("$order", order.all { it >= 0 } && order == order.sorted())
    val store = source("android/ClipStore.kt")
    assertTrue(store.contains("fun captureOnOpen(clipboard: ClipboardManager): Boolean? = read(clipboard, null, \"app\", null)"))
    assertTrue(store.contains("fun maySave(source: String?, stamp: Long): Boolean = mayCapture(source) && !copiedInListedApp(stamp) &&\n    CapturePolicy.appOpenAllows(settledAt(), stamp, "))
    assertTrue("an image is asked again after its slow read", store.contains("timedOut.get() || !maySave(source, stamp)) {"))
  }

  @Test fun `the service reads the clipboard only through the store, so an announced copy is judged by its copy time too`() {
    assertFalse(source("android/CaptureService.kt").contains(".primaryClip"))
  }

  @Test fun `the app opens through the same read`() {
    val module = source("ClipboardCoreModule.kt")
    assertTrue(module.contains("captureOnOpen(clipboard)"))
    assertFalse("the app reads the clipboard only through the store", module.contains(".primaryClip"))
  }

  @Test fun `a pause takes no focus and reads nothing when the bubble opens`() {
    val read = body("android/CaptureService.kt", "readOnOpen")
    assertTrue(read.indexOf("mayCapture(null)) return then()") in 0 until read.indexOf("captureOnOpen("))
  }
}
