package expo.modules.placereminders.core

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

// The notice showed the item's title as VISIBILITY_PRIVATE with no public version, which a default lock screen ("Show
// sensitive content" on) shows in full. It now says only generic words; the title is in the app.
class PlaceNoticeTest {
  @Test fun theWordsAreGeneric() {
    assertEquals("A place reminder", PlaceNotice.TITLE)
    assertEquals("Tap to see it.", PlaceNotice.TEXT)
  }

  // The glue needs a device, so its source text is pinned: the item title never reaches the notification.
  @Test fun theNoticeCarriesNoItemTitle() {
    val t = File("src/main/java/expo/modules/placereminders/android/Notices.kt").readLines().filterNot { it.trimStart().startsWith("//") }.joinToString("\n")
    val post = t.substringAfter("fun post(")
    assertTrue(post, post.startsWith("context: Context, itemId: String)"))
    assertTrue(post.contains(".setContentTitle(PlaceNotice.TITLE)") && post.contains(".setContentText(PlaceNotice.TEXT)"))
    assertFalse(post.contains("title"))
    val receiver = File("src/main/java/expo/modules/placereminders/android/PlaceReminderReceiver.kt").readText()
    assertTrue(receiver.contains("Notices.post(context, itemId)"))
  }
}
