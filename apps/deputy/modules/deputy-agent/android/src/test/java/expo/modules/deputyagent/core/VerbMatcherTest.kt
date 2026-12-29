package expo.modules.deputyagent.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test

class VerbMatcherTest {
  @Test fun matchesAWholeWordInAnyCase() {
    assertEquals("send", VerbMatcher.match("SEND"))
    assertEquals("pay", VerbMatcher.match("Pay now"))
    assertEquals("delete", VerbMatcher.match("Delete, 3 items"))
    assertEquals("approve", VerbMatcher.match("Approve sign-in"))
  }

  @Test fun clearOnlyCountsWithWhatItClears() {
    assertNull("a calculator's C key", VerbMatcher.match("clear"))
    assertEquals("clear", VerbMatcher.match("Clear chat"))
    assertEquals("clear", VerbMatcher.match("Clear watch history"))
    assertEquals("clear", VerbMatcher.match("Clear all"))
  }

  @Test fun ignoresAVerbInsideALongerWord() {
    assertNull(VerbMatcher.match("Sender"))
    assertNull(VerbMatcher.match("Display"))
    assertNull(VerbMatcher.match("Booked"))
  }

  @Test fun matchesMultiWordVerbsOnlyAsAPhrase() {
    assertEquals("sign out", VerbMatcher.match("Sign out of this account"))
    assertEquals("log out", VerbMatcher.match("log  out"))
    assertNull(VerbMatcher.match("Sign in"))
    assertNull(VerbMatcher.match("Out of sign"))
  }

  @Test fun splitsViewIdsAndCamelCaseButNotThePackage() {
    assertEquals("send", VerbMatcher.match("com.whatsapp:id/send"))
    assertEquals("send", VerbMatcher.match("com.app:id/btnSend"))
    assertEquals("submit", VerbMatcher.match("submit_button"))
    assertNull(VerbMatcher.match("com.example.share:id/title"))
  }

  @Test fun checksTextDescriptionHintAndViewIdOfANode() {
    fun n(text: String? = null, desc: String? = null, hint: String? = null, viewId: String? = null) =
      NodeRef("p", text, desc, hint, viewId, Bounds(0, 0, 10, 10), clickable = true)
    assertEquals("send", VerbMatcher.match(n(text = "Send")))
    assertEquals("buy", VerbMatcher.match(n(desc = "Buy now")))
    assertEquals("reply", VerbMatcher.match(n(hint = "Reply")))
    assertEquals("delete", VerbMatcher.match(n(viewId = "p:id/delete_icon")))
    assertNull(VerbMatcher.match(n(text = "Inbox", desc = "Folder", viewId = "p:id/inbox")))
  }

  @Test fun readsALabelLiftedFromChildren() = assertEquals(
    "delete",
    VerbMatcher.match(NodeRef("p", null, null, null, null, Bounds(0, 0, 10, 10), clickable = true, childText = "Delete account")),
  )

  @Test fun pairForwardAndDialAreIrreversible() {
    assertEquals("pair", VerbMatcher.match("Pair device"))
    assertEquals("forward", VerbMatcher.match("Forward"))
    assertEquals("dial", VerbMatcher.match("Dial 0300 1234567"))
  }

  @Test fun readsUrduButtonLabels() {
    assertEquals("بھیجیں", VerbMatcher.match("بھیجیں"))
    assertEquals("بھیجو", VerbMatcher.match("پیغام بھیجو"))
    assertEquals("ادا کریں", VerbMatcher.match("بل ادا کریں"))
    assertEquals("ادائیگی", VerbMatcher.match("ادائیگی کریں"))
    assertEquals("حذف", VerbMatcher.match("حذف کریں"))
    assertEquals("مٹائیں", VerbMatcher.match("یہ چیٹ مٹائیں"))
    assertEquals("پوسٹ", VerbMatcher.match("پوسٹ"))
    assertEquals("خریدیں", VerbMatcher.match("ابھی خریدیں"))
    assertEquals("تصدیق", VerbMatcher.match("تصدیق"))
    assertEquals("منتقل", VerbMatcher.match("رقم منتقل کریں"))
  }

  @Test fun sellingAsksInUrduArabicAndRomanUrduToo() {
    for (l in listOf("فروخت", "فروخت کریں", "ابھی بیچیں", "بیچو", "بیچ دو", "بيع", "بيع الآن", "البيع", "بِع", "farokht karein", "becho", "bechein", "Bech do", "bech dein")) assertNotNull(l, VerbMatcher.match(l))
    for (l in listOf("بیچ میں", "بعد", "طبيعي", "beach", "bech")) assertNull(l, VerbMatcher.match(l))
  }

  @Test fun readsArabicButtonLabelsWithOrWithoutMarksAndHamza() {
    assertEquals("ارسال", VerbMatcher.match("إرسال"))
    assertEquals("ارسل", VerbMatcher.match("أرسل"))
    assertEquals("ارسال", VerbMatcher.match("ارسال"))
    assertEquals("ادفع", VerbMatcher.match("ادفع الآن"))
    assertEquals("دفع", VerbMatcher.match("دفع"))
    assertEquals("حذف", VerbMatcher.match("حَذْف"))
    assertEquals("احذف", VerbMatcher.match("احذف الرسالة"))
    assertEquals("نشر", VerbMatcher.match("نشر"))
    assertEquals("شراء", VerbMatcher.match("شراء"))
    assertEquals("تاكيد", VerbMatcher.match("تأكيد"))
    assertEquals("تحويل", VerbMatcher.match("تحويل"))
  }

  @Test fun readsRomanUrduAndMixedLabels() {
    assertEquals("bhejo", VerbMatcher.match("Bhejo"))
    assertEquals("bhejein", VerbMatcher.match("Message bhejein"))
    assertEquals("ada karein", VerbMatcher.match("Bill ada karein"))
    assertEquals("delete", VerbMatcher.match("Delete karein"))
    assertEquals("send", VerbMatcher.match("Send بھیجیں"))
    assertEquals("send", VerbMatcher.match("بھیج Send"))
  }

  @Test fun nonLatinWordsDoNotMatchInsideLongerWordsOrWhenUnrelated() {
    assertNull(VerbMatcher.match("ڈاک"))
    assertNull(VerbMatcher.match("الرئيسية"))
    assertNull(VerbMatcher.match("ادا"))
    assertNull(VerbMatcher.match("ada"))
    assertNull(VerbMatcher.match("حذفان"))
  }

  @Test fun urduAndArabicViewLabelsOnANodeAreChecked() {
    val n = NodeRef("p", "إرسال", null, null, null, Bounds(0, 0, 10, 10), clickable = true)
    assertEquals("ارسال", VerbMatcher.match(n))
  }

  @Test fun anEnglishVerbGluedToANonAsciiLetterStillMatches() {
    assertEquals("confirm", VerbMatcher.match("Confirmé"))
    assertEquals("send", VerbMatcher.match("Sendبھیجیں"))
  }
}
