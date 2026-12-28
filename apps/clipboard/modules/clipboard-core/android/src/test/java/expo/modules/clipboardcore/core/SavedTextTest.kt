package expo.modules.clipboardcore.core

import org.junit.Assert.assertEquals
import org.junit.Test

class SavedTextTest {
  @Test fun `a name and a text are saved, up to 2,000 characters`() {
    assertEquals(SavedText.SAVED, SavedText.check("Home", "1 Example Street"))
    assertEquals(SavedText.SAVED, SavedText.check("Account", "XX00 TEST 0000 1111 2222"))
    assertEquals(SavedText.SAVED, SavedText.check("Reply", "x".repeat(SharedText.MAX_CHARS)))
    // Never cut without a word: the end of an address would be missing at the paste.
    assertEquals(SavedText.TOO_LONG, SavedText.check("Reply", "x".repeat(SharedText.MAX_CHARS + 1)))
  }

  @Test fun `an empty name or text is refused`() {
    for (blank in listOf("", "  ", "\n")) {
      assertEquals(SavedText.NO_NAME, SavedText.check(blank, "text"))
      assertEquals(SavedText.NO_TEXT, SavedText.check("Name", blank))
    }
  }

  @Test fun `a one-time code or PIN is refused in every form the code rule knows`() {
    for (code in listOf("4829", "482913", "482 913", "482-913", "۴۸۲۹۱۳", "\u200F482913\u200F", "48 21 93", " 48291357\n")) {
      assertEquals(code, SavedText.CODE, SavedText.check("Door", code))
    }
    assertEquals(SavedText.SAVED, SavedText.check("Account", "00001111222233"))
  }
}
