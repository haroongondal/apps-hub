package expo.modules.inflowcore.core

import java.time.LocalDate
import java.time.LocalDateTime
import java.time.LocalTime
import java.time.ZoneId
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class StatedDatesTest {
  private val zone = ZoneId.of("Asia/Karachi")
  private fun at(s: String) = LocalDateTime.parse(s).atZone(zone).toInstant().toEpochMilli()
  private val sent = at("2026-12-27T17:00")   // a Sunday

  @Test fun readsTheDaysAMessageNames() {
    for ((text, days) in listOf(
      "Your bill of Rs 14,380 is due on 6 January 2027." to "2027-01-06",
      "Pay by 6 Jan to avoid a late fee" to "2027-01-06",
      "Due date: 31-Dec-26" to "2026-12-31",
      "Due date 31/12/2026" to "2026-12-31",
      "Last date 31-12-2026, or 05-01-2027 with a fee" to "2026-12-31 2027-01-05",   // the 31 shows this sender writes the day first
      "Due 12/31/2026, fee after 01/05/2027" to "2026-12-31 2027-01-05",   // and this one the month
      "Last date 05-05-2027" to "2027-05-05",
      "Come the day after tomorrow" to "2026-12-29",
      "Submit before 2026-12-30." to "2026-12-30",
      "See you January 9th at 3 pm" to "2027-01-09",
      "Meeting on 6 Jan 11 am" to "2027-01-06",
      "Send it by tomorrow" to "2026-12-28",
      "Please reply today" to "2026-12-27",
      "Ali will come on Friday" to "2027-01-01",
      "آخری تاریخ ۳۱ دسمبر" to "2026-12-31",
      "Order 1 on 30 Dec, order 2 on 31 Dec" to "2026-12-30 2026-12-31",
      // Not a day, or not one still to come, or one that could mean two days.
      "PKR 500 paid on 15 Nov 2026" to "", "PKR 500 paid on 15 Nov" to "", "You spent 1,500.50 at 12:30" to "", "A fee of Rs 5 may apply" to "", "Tx 20261231123" to "",
      "Come next Friday" to "", "Come on Sunday" to "", "Kal tak bhej dein" to "", "31 February" to "", "Call 0300-1234567" to "", "Version 10.12" to "",
      "Payment due 01/05/2027" to "",   // 1 May or 5 January
      "See you there.\n\nOn Sun, 27 Dec 2026 at 10:05 Example Person <a@example.com> wrote:\n> Dinner on 30 Dec?" to "",
      "> Dinner on 30 Dec?\nYes, on 31 Dec" to "2026-12-31",
      "Thanks!\n-----Original Message-----\nSent: 28 December 2026" to "",
    )) assertEquals(text, days, StatedDates.read(text, sent, zone).days.sorted().joinToString(" "))
  }

  @Test fun readsTheTimesAMessageNames() {
    assertEquals(setOf(LocalTime.of(15, 0)), StatedDates.times("at 3 pm"))
    assertEquals(setOf(LocalTime.of(15, 30), LocalTime.of(9, 5)), StatedDates.times("3:30 p.m. or 09:05"))
    assertEquals(setOf(LocalTime.of(0, 0)), StatedDates.times("12 am"))
    assertTrue(StatedDates.times("Rs 1,530 for 3 people, 13 pm").isEmpty())
  }

  private fun due(text: String, picked: String?, only: Boolean = true) = StatedDates.due(text, sent, picked?.let { LocalDateTime.parse(it) }, only, zone)

  @Test fun aLoneDayAheadIsTakenWhenTheAiGaveNoneOrTheSame() {
    for (picked in listOf(null, "2027-01-06T23:59", "2027-01-06T09:00")) assertEquals(at("2027-01-06T23:59"), due("Your bill is due on 6 January", picked))
    assertEquals(at("2027-01-09T15:00"), due("Photographer on 9 January at 3 pm", "2027-01-09T15:00"))
    assertEquals("a time nobody tied to the day", at("2027-01-06T23:59"), due("Seen at 10:05. Pay by 6 January", null))
  }

  @Test fun whenTheAiAndTheMessageDisagreeOrTheMessageIsUnclearTheOwnerIsAsked() {
    assertNull("the AI means another day", due("Your bill is due on 6 January", "2027-01-08T23:59"))
    for (text in listOf(
      "Got your note today, pay by next Friday", "Payment due 01/05/2027", "Bill made on 28 December, due 01/05/2027", "Shop opens on 30 Dec. Pay kal tak", "Reply by Sunday, we open on 30 Dec",
      "Please confirm.\n\nOn Sun, 27 Dec 2026 at 10:05 Example Person <a@example.com> wrote:\n> Can you come?",
    )) {
      assertNull(text, due(text, null))
      assertNull(text, due(text, "2027-01-05T10:05"))
    }
    assertNull("the day is not the one asked for", due("Office is closed on 31 Dec. Please send your documents", null))
    assertNull(due("The match is on 30 December.\nCall me", null))
    assertEquals(at("2026-12-31T23:59"), due("Office is closed tonight. Please send your documents before 31 Dec.", "2026-12-31T23:59"))
    assertEquals(at("2026-12-31T23:59"), due("We moved. Please send your documents by 31 Dec. Thank you.", null))
    assertNull("a day already here is not taken alone", due("Got your note today", null))
    assertEquals("but the AI may pick it", at("2026-12-27T23:59"), due("Please pay today", "2026-12-27T23:59"))
  }

  // The same sender's other messages in the batch show how it writes a date.
  @Test fun aSendersUsualOrderSettlesASwappableDate() {
    fun item(id: Long, sender: String, text: String) = AiInput(id, "Messages", sender, null, text, sent)
    val batch = listOf(item(1, "Bank", "Payment due 05/01/2027"), item(2, "Bank", "Statement of 31/12/2026"), item(3, "Shop", "Payment due 05/01/2027"))
    val reply = """{"items":[${batch.joinToString(",") { """{"id":${it.itemId},"kind":"bill","summary":"Bill ${it.itemId}.","importance":"high","money":null,"todos":[{"text":"Pay","due":"2027-01-05"}],"tags":[],"suggest":null}""" }}]}"""
    assertEquals(listOf(at("2027-01-05T23:59"), null, null), AiBatch.parse(reply, batch, zone).map { it.todos.single().dueAt })
  }

  @Test fun ofSeveralDaysOnlyOneTheMessageNamesIsTakenAndNoneIsMadeUp() {
    val two = "Bill made on 28 Dec, due 6 Jan"
    assertEquals(at("2027-01-06T23:59"), due(two, "2027-01-06T23:59"))
    assertNull(due(two, null))
    assertNull(due(two, "2027-01-10T23:59"))
    assertNull("a day the message never names", due("Please send the rent", "2026-12-31T09:00"))
    assertNull("two to-dos: which one is the day for?", due("Call Sara, and pay by 6 Jan", null, only = false))
    assertEquals(at("2027-01-06T23:59"), due("Call Sara, and pay by 6 Jan", "2027-01-06T09:00", only = false))   // the day is there, 09:00 is not
  }

  @Test fun aReplyFromTheAiKeepsOnlyDaysTheItemNames() {
    val item = AiInput(1, "Messages", "K-Electric", null, "Bill Rs 14,380. Pay by 6 January.", sent)
    fun todo(due: String) = AiBatch.parse("""{"items":[{"id":1,"kind":"bill","summary":"A bill.","importance":"high","money":null,"todos":[{"text":"Pay the bill","due":$due}],"tags":[],"suggest":null}]}""", listOf(item), zone).single().todos.single()
    for (due in listOf("null", "\"2027-01-06\"", "\"2027-01-06T09:00\"")) assertEquals(due, AiTodo("Pay the bill", at("2027-01-06T23:59")), todo(due))
    assertNull(todo("\"2027-02-01T09:00\"").dueAt)
    assertTrue(TodoReminders.allDay(todo("null").dueAt!!, zone))
    assertEquals(LocalDate.parse("2027-01-06"), StatedDates.read(item.text, sent, zone).days.single())
  }
}
