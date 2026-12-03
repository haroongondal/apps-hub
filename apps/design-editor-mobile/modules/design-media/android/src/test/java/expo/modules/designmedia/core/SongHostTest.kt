package expo.modules.designmedia.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class SongHostTest {
  @Test fun onlyFreesoundOverHttpsMayStream() {
    assertTrue(SongHost.allowed("https://cdn.freesound.org/previews/1/1_2-hq.mp3"))
    assertTrue(SongHost.allowed("https://FREESOUND.org/data/a.mp3"))
    listOf(
      "http://cdn.freesound.org/a.mp3", "https://freesound.org.evil.com/a.mp3", "https://evil.com/freesound.org/a.mp3",
      "file:///sdcard/a.mp3", "content://media/external/audio/1", "", "https://cdn.freesound.org/" + "a".repeat(2000),
    ).forEach { assertFalse(it, SongHost.allowed(it)) }
    assertFalse(SongHost.allowed(null))
  }

  @Test fun aPasteIsShortPlainTextOrNothing() {
    assertEquals("abc123", SongHost.pasteText("abc123"))
    assertNull(SongHost.pasteText(null))
    assertNull(SongHost.pasteText("   "))
    assertNull(SongHost.pasteText("x".repeat(SongHost.PASTE_MAX + 1)))
  }
}
