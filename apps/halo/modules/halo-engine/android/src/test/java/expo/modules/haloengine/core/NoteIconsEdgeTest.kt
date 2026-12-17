package expo.modules.haloengine.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** Wave 7: the always-on icon row when a notification is posted again with other flags. */
class NoteIconsEdgeTest {
  private fun note(key: String, pkg: String, at: Long, importance: Int = 3, summary: Boolean = false, secret: Boolean = false) =
    PostedNote(key, pkg, false, importance, summary, null, at, secret = secret)

  // A notification posted again as secret (the app's visibility or the owner's channel override) must leave the lock screen's icon row.
  @Test fun aNotificationPostedAgainAsSecretLosesItsIcon() {
    val icons = NoteIcons("own.app")
    icons.posted(note("k", "bank", 1))
    assertEquals(listOf(IconCount("bank", 1)), icons.top())
    assertTrue("the row changed, so it redraws", icons.posted(note("k", "bank", 2, secret = true)))
    assertTrue(icons.top().isEmpty())
    assertTrue(icons.groups().isEmpty())
  }

  @Test fun aNotificationPostedAgainAsSilentOrAsASummaryLosesItsIcon() {
    val icons = NoteIcons("own.app")
    icons.posted(note("a", "chat", 1))
    icons.posted(note("b", "mail", 2))
    icons.posted(note("a", "chat", 3, importance = 2))
    icons.posted(note("b", "mail", 4, summary = true))
    assertTrue(icons.top().isEmpty())
  }

  @Test fun anIneligibleFirstPostChangesNothing() {
    val icons = NoteIcons("own.app")
    assertEquals(false, icons.posted(note("k", "bank", 1, secret = true)))
    assertTrue(icons.top().isEmpty())
  }
}
