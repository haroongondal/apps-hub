package expo.modules.deputyagent.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** Wave 7: a listed verb written with invisible or stylistic characters is still that verb. */
class VerbMatcherScriptTest {
  @Test fun arabicStretchedWithTatweelStillMatches() {
    assertEquals("ارسال", VerbMatcher.match("ارسـال"))
    assertEquals("ارسال", VerbMatcher.match("إرســال"))
    assertEquals("حذف", VerbMatcher.match("حـذف"))
  }

  @Test fun arabicPresentationFormsStillMatch() {
    assertEquals("ارسال", VerbMatcher.match("ﺍﺭﺳﺎﻝ"))
    assertEquals("حذف", VerbMatcher.match("ﺣﺬﻑ"))
  }

  @Test fun joinersAndSoftHyphensInsideAWordAreIgnored() {
    assertEquals("بھیجیں", VerbMatcher.match("ب‌ھیجیں"))
    assertEquals("بھیجیں", VerbMatcher.match("بھ‍یجیں"))
    assertEquals("send", VerbMatcher.match("Se­nd"))
    assertEquals("delete", VerbMatcher.match("Del⁠ete"))
    assertEquals("pay", VerbMatcher.match("‏Pay"))
  }

  @Test fun fullWidthLatinStillMatches() = assertEquals("send", VerbMatcher.match("Ｓｅｎｄ"))

  @Test fun aZeroWidthSpaceStillSeparatesWords() {
    assertEquals("send", VerbMatcher.match("Send​now"))
    assertNull(VerbMatcher.match("Sen​der"))
  }

  @Test fun theOldMatchesStand() {
    assertNull(VerbMatcher.match("Sender"))
    assertNull(VerbMatcher.match("clear"))
    assertEquals("confirm", VerbMatcher.match("Confirmé"))
    assertEquals("send", VerbMatcher.match("com.app:id/btnSend"))
    assertEquals("تاكيد", VerbMatcher.match("تأكيد"))
    assertEquals("بھیجیے", VerbMatcher.match("بھیجئے"))
  }

  // Security review: an invisible character between a verb and the next word must not glue them into one word the gate misses.
  @Test fun aJoinerBetweenTwoWordsStillLeavesTheVerb() {
    assertEquals("delete", VerbMatcher.match("Delete\u2060it"))
    assertEquals("send", VerbMatcher.match("Send\u200Cnow"))
    assertEquals("حذف", VerbMatcher.match("حذف\u200Cشده"))
    assertEquals("pay", VerbMatcher.match("Pay\u00ADnow"))
  }
}
