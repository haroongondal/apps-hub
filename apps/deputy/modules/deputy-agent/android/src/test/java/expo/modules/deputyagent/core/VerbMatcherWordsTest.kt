package expo.modules.deputyagent.core

import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Wave 7: everyday ways of writing send, pay and delete in the four languages the gate claims. */
class VerbMatcherWordsTest {
  @Test fun commonSpellingsAreIrreversible() {
    listOf(
      "Unsend", "Donate now",
      "بل ادا کر دیں", "پیغام بھیج دیں", "بھیج دو",
      "مسح", "امسح الكل", "الإرسال",
      "bhej dein", "Bhej dain", "mita do", "Bill ada kar do", "hata do",
    ).forEach { assertNotNull(it, VerbMatcher.match(it)) }
  }

  @Test fun everydayWordsAroundThemAreNot() {
    listOf("Sent", "Message", "پیغام", "ادا", "Ada", "Bhejne wala", "Kar do", "حول التطبيق").forEach { assertNull(it, VerbMatcher.match(it)) }
  }

  @Test fun thePaymentLineKnowsTheSamePayWords() {
    assertTrue(PaymentGate.isPayment(true, "Chat", "Tap", "بل ادا کر دیں"))
    assertTrue(PaymentGate.isPayment(true, "Chat", "Tap", "Bill ada kar do"))
    assertFalse(PaymentGate.isPayment(true, "Chat", "Tap", "Ada ka message"))
  }
}
