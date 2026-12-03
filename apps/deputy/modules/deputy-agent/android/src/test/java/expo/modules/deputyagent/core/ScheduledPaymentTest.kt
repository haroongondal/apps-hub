package expo.modules.deputyagent.core

import java.time.DayOfWeek
import java.time.ZoneOffset
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Owner decision 2026-12-03: PAYMENTS_ALLOWED is false. A repeating task that reads like a payment (in any of the gate's
 * languages) never starts on its schedule; it is skipped with the Run now notification and starts only from the owner's tap.
 */
class ScheduledPaymentTest {
  private val paying = listOf(
    "Pay my electricity bill in the bank app", "Bijli ka bill ada karo", "Ali ko 500 paise bhejo", "بجلی کا بل ادا کریں",
    "ہر ماہ کرایہ ٹرانسفر کریں", "Withdraw 5000 from my account", "Top-up my phone", "Order my usual groceries",
  )
  private val plain = listOf("Tell me my bank balance", "Ammi ko good morning bhejo", "Summarise my unread email", "Send the photo to Ali")

  private fun schedule(task: String) = Schedule("s1", "Task", task, 8, 0, DayOfWeek.entries.toSet(), true, 0L)

  private fun begin(task: String, byOwner: Boolean = false, blocker: String? = null, starts: MutableList<String>) =
    ScheduledRun.begin(schedule(task), 0L, 0L, ZoneOffset.UTC, blocker, byOwner = byOwner) { t, _, _ -> starts += t; "r${starts.size}" }

  @Test fun theSafeChoiceIsBuiltIn() {
    assertFalse(ScheduledRun.PAYMENTS_ALLOWED)
  }

  @Test fun paymentsInUrduAndRomanUrduAreRefusedLikeEnglish() {
    paying.forEach { assertEquals(it, ScheduledRun.NO_PAYMENTS, ScheduledRun.paymentRefusal(it)) }
  }

  @Test fun otherTasksAreUntouched() {
    plain.forEach { assertNull(it, ScheduledRun.paymentRefusal(it)) }
    assertNull(ScheduledRun.paymentRefusal("Bijli ka bill ada karo", allowed = true))
  }

  @Test fun aScheduledPaymentLikeTaskNeverStartsEvenWithNothingInTheWay() {
    val starts = mutableListOf<String>()
    paying.forEach { assertEquals(it, Begin.Failed(ScheduledRun.NO_PAYMENTS), begin(it, starts = starts)) }
    assertTrue("a payment-like task started on its schedule: $starts", starts.isEmpty())
  }

  @Test fun aScheduledTaskThatDoesNotReadLikeAPaymentStillStarts() {
    val starts = mutableListOf<String>()
    plain.forEach { assertTrue(it, begin(it, starts = starts) is Begin.Started) }
    assertEquals(plain, starts)
  }

  @Test fun theSkipSaysHowToRunItAndTheNotificationOffersRunNow() {
    assertTrue(ScheduledRun.NO_PAYMENTS.contains("Run now"))
    assertTrue(ScheduledRun.NO_PAYMENTS.contains("asks you before it pays"))
  }

  @Test fun theOwnersRunNowTapStartsAPaymentLikeTaskWithTheSameTextAsATypedTask() {
    val starts = mutableListOf<String>()
    paying.forEach { assertTrue(it, begin(it, byOwner = true, starts = starts) is Begin.Started) }
    assertEquals(paying, starts)
  }

  @Test fun runNowStillWaitsForAnUnlockedPhoneAndAFreeDeputy() {
    val starts = mutableListOf<String>()
    val locked = ScheduledRun.blocker(serviceOn = true, keySet = true, busy = false, unlocked = false)!!
    assertEquals(Begin.Failed(locked), begin(paying[0], byOwner = true, blocker = locked, starts = starts))
    assertTrue(starts.isEmpty())
  }

  @Test fun theRepeatingTabSaysOnePlainSentenceOnlyForAPaymentLikeTask() {
    paying.forEach { assertEquals(it, ScheduledRun.PAYMENT_NOTICE, ScheduledRun.paymentNotice(it)) }
    plain.forEach { assertNull(it, ScheduledRun.paymentNotice(it)) }
    assertNull(ScheduledRun.paymentNotice(paying[0], allowed = true))
    val notice = ScheduledRun.PAYMENT_NOTICE
    assertTrue(notice.endsWith(".") && notice.dropLast(1).none { it == '.' || it == '!' || it == '?' })
    assertTrue(notice.contains("Run now"))
  }
}
