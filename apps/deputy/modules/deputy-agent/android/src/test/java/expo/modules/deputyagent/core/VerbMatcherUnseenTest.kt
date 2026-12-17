package expo.modules.deputyagent.core

import org.junit.Assert.assertEquals
import org.junit.Test

/** A label that reads "Send" on screen must ask, whatever invisible character sits inside the word. */
class VerbMatcherUnseenTest {
  private fun tag(c: Char) = String(Character.toChars(0xE0000 + c.code))

  @Test fun aZeroWidthSpaceInsideAVerbStillAsks() {
    assertEquals("send", VerbMatcher.match("Se​nd"))
    assertEquals("pay", VerbMatcher.match("P​ay now"))
  }

  @Test fun aTagCharacterInsideAVerbStillAsks() {
    assertEquals("delete", VerbMatcher.match("Del${tag('x')}ete"))
  }

  @Test fun otherFormatCharactersInsideAVerbStillAsk() {
    for (cp in listOf(0x180E, 0x2061, 0x206A, 0x206F, 0xFFF9, 0x110BD)) {
      assertEquals(Integer.toHexString(cp), "confirm", VerbMatcher.match("Con" + String(Character.toChars(cp)) + "firm"))
    }
  }

  @Test fun aZeroWidthSpaceBetweenTwoWordsStillAsks() {
    assertEquals("send", VerbMatcher.match("Send​now"))
  }
}
