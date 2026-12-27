package expo.modules.inflowcore.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

// Android shows a VISIBILITY_PRIVATE notification's full content on a secure lock screen unless the owner turned off "Show
// sensitive content", which is on by default. So "Take <medicine>", "Reply to <name>" and a report's amounts reached the lock
// screen. Personal detail is now either left out of the content or the notification is secret.
class LockScreenNoticeTest {
  private val zone = java.time.ZoneId.of("Asia/Karachi")

  @Test fun aMedicineReminderNeverNamesTheMedicineOrTheDose() {
    val n = LockScreenNotice.medicine("08:00")
    assertEquals(Notice("Medicine reminder", "Time for your 08:00 dose", LockScreenNotice.PRIVATE), n)
    assertFalse(n.toString().contains("Take"))
  }

  @Test fun aToDoReminderSaysOnlyWhen() {
    assertEquals(Notice("To-do reminder", "A to-do is due at 15:00", LockScreenNotice.PRIVATE), LockScreenNotice.todo("15:00"))
    assertEquals("A to-do is due today", LockScreenNotice.todo(null).text)
  }

  @Test fun replyAndMoneySuggestionsCanNameSomeoneSoTheyAreSecret() {
    for ((kind, title) in listOf(
      SuggestionKind.REPLY to SuggestionTitle.of(SuggestionKind.REPLY, "Ali Raza", null, 0, zone),
      SuggestionKind.REPLY to SuggestionTitle.of(SuggestionKind.REPLY, null, null, 0, zone),
      SuggestionKind.MONEY to SuggestionTitle.of(SuggestionKind.MONEY, "علی", null, 0, zone, moneyIn = true),
      SuggestionKind.MONEY to SuggestionTitle.of(SuggestionKind.MONEY, "Daraz", null, 0, zone),
    )) assertEquals(title, LockScreenNotice.SECRET, LockScreenNotice.suggestion(kind, title).visibility)
  }

  @Test fun billAndMeetingTitlesCarryOnlyAKindAndADateSoTheyStayPrivateWithAPublicVersion() {
    val bill = SuggestionTitle.of(SuggestionKind.BILL, "K-Electric", 1_764_700_000_000, 0, zone)
    val event = SuggestionTitle.of(SuggestionKind.EVENT, "Dr Ahmed", 1_764_700_000_000, 0, zone)
    assertFalse(bill.contains("K-Electric") || event.contains("Ahmed"))
    assertEquals(Notice(bill, null, LockScreenNotice.PRIVATE), LockScreenNotice.suggestion(SuggestionKind.BILL, bill))
    assertEquals(LockScreenNotice.PRIVATE, LockScreenNotice.suggestion(SuggestionKind.EVENT, event).visibility)
  }

  @Test fun aBillReminderIsPrivateOnlyForACodeBuiltBillTitleElseSecret() {
    assertEquals(LockScreenNotice.PRIVATE, LockScreenNotice.billReminder("Bill due 3 Dec").visibility)
    assertEquals(LockScreenNotice.PRIVATE, LockScreenNotice.billReminder("Bill due soon").visibility)
    // A title restored from meta that is not a bill title (an older build, a damaged row) fails closed.
    for (t in listOf("Reply to Ali", "Large debit at Daraz", "", "Bill due 3 Dec\nAli")) assertEquals(t, LockScreenNotice.SECRET, LockScreenNotice.billReminder(t).visibility)
  }

  @Test fun aReportWithAmountsIsSecretAndOneWithoutStaysPrivate() {
    val r = LockScreenNotice.report("Your weekly report is ready", "Week of 24 Nov: out PKR 12,500.00, top Food")
    assertEquals(LockScreenNotice.SECRET, r.visibility)
    assertEquals("Week of 24 Nov: out PKR 12,500.00, top Food", r.text)
    assertEquals(Notice("Your weekly report is ready", null, LockScreenNotice.PRIVATE), LockScreenNotice.report("Your weekly report is ready", " "))
  }

  @Test fun theValuesAreAndroidsVisibilityConstants() {
    assertEquals(-1, LockScreenNotice.SECRET)
    assertEquals(0, LockScreenNotice.PRIVATE)
    assertTrue(LockScreenNotice.SECRET < LockScreenNotice.PRIVATE)
  }
}
