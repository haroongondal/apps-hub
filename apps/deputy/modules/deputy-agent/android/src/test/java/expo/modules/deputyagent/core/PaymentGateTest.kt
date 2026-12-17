package expo.modules.deputyagent.core

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class PaymentGateTest {
  @Test fun aPayingStepIsAPayment() {
    assertTrue(PaymentGate.isPayment(true, "K-Electric", "Tap", "Pay now"))
    assertTrue(PaymentGate.isPayment(true, "Daraz", "Tap", "Place order"))
    assertTrue(PaymentGate.isPayment(true, "Some app", "Tap", "Transfer"))
    assertTrue(PaymentGate.isPayment(true, "Some app", "Tap", "Proceed to checkout"))
    assertTrue(PaymentGate.isPayment(true, "Some app", "Tap", "ادائیگی کریں"))
    assertTrue(PaymentGate.isPayment(true, "Some app", "Tap", "Bill ada karein"))
  }

  @Test fun anyOkStepInAMoneyAppIsAPayment() {
    assertTrue(PaymentGate.isPayment(true, "Easypaisa", "Tap", "Confirm"))
    assertTrue(PaymentGate.isPayment(true, "Meezan Bank", "Tap", "Send"))
    assertTrue(PaymentGate.isPayment(true, "Google Pay", "Tap", "Next"))
  }

  @Test fun otherStepsAreNot() {
    assertFalse(PaymentGate.isPayment(true, "WhatsApp", "Tap", "Send"))
    assertFalse(PaymentGate.isPayment(true, "Gallery", "Tap", "Delete"))
    assertFalse(PaymentGate.isPayment(true, "Chrome", "Open link", "https://example.com/"))
    assertFalse(PaymentGate.isPayment(true, "Settings", "Tap a spot with no label", null))
    assertFalse(PaymentGate.isPayment(true, "Notes", "Tap", "Display"))
  }

  @Test fun aQuestionIsNeverAPayment() =
    assertFalse(PaymentGate.isPayment(false, "Easypaisa", "Which account should I pay from?", null))
}
