package expo.modules.deputyagent.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** Wave 7: when the owner turns PAYMENTS_ALLOWED off, a repeating payment is refused in any of the gate's languages. */
class ScheduledPaymentTest {
  @Test fun paymentsInUrduAndRomanUrduAreRefusedLikeEnglish() {
    listOf("Bijli ka bill ada karo", "Ali ko 500 paise bhejo", "بجلی کا بل ادا کریں", "ہر ماہ کرایہ ٹرانسفر کریں", "Withdraw 5000 from my account", "Top-up my phone")
      .forEach { assertEquals(it, ScheduledRun.NO_PAYMENTS, ScheduledRun.paymentRefusal(it, allowed = false)) }
  }

  @Test fun otherTasksAndTheCurrentSwitchAreUntouched() {
    assertNull(ScheduledRun.paymentRefusal("Tell me my bank balance", allowed = false))
    assertNull(ScheduledRun.paymentRefusal("Ammi ko good morning bhejo", allowed = false))
    assertNull(ScheduledRun.paymentRefusal("Bijli ka bill ada karo"))
  }
}
