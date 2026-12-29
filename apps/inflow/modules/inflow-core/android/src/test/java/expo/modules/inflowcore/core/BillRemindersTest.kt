package expo.modules.inflowcore.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class BillRemindersTest {
  private val now = 1_800_000_000_000L
  private val hour = 3_600_000L

  @Test fun formatAndParseRoundTrip() {
    val list = listOf(BillReminder(3, now + hour), BillReminder(7, now + 2 * hour))
    assertEquals(list, BillReminders.parse(BillReminders.format(list)))
    assertNull(BillReminders.format(emptyList()))
    assertEquals(emptyList<BillReminder>(), BillReminders.parse(null))
    assertEquals(emptyList<BillReminder>(), BillReminders.parse(""))
  }

  @Test fun badPartsAreSkippedAndAnIdAppearsOnce() {
    assertEquals(listOf(BillReminder(2, 5)), BillReminders.parse("x:1,0:5,-1:5,2:0,2,:,2:5"))
    assertEquals(listOf(BillReminder(4, 9)), BillReminders.parse("4:8,4:9"))
  }

  @Test fun runningABillAgainReplacesItsReminder() {
    val one = BillReminders.add(emptyList(), BillReminder(4, now + hour))
    val two = BillReminders.add(one, BillReminder(4, now + 5 * hour))
    assertEquals(listOf(BillReminder(4, now + 5 * hour)), two)
    assertEquals(emptyList<BillReminder>(), BillReminders.remove(two, 4))
    assertEquals(two, BillReminders.remove(two, 99))
  }

  // Run closes a bill, so its reminder is what tells "reminded, not paid" from "paid", also on the due day after it rang.
  @Test fun aBillStaysRemindedAfterItsReminderRang() {
    val set = BillReminders.format(listOf(BillReminder(4, now + hour), BillReminder(5, now)))
    assertEquals(setOf(4L, 5L), BillReminders.reminded(set, null))
    val rung = BillReminders.rung(null, BillReminder(5, now))
    assertEquals(setOf(4L, 5L), BillReminders.reminded(BillReminders.format(listOf(BillReminder(4, now + hour))), rung))
    assertEquals(emptySet<Long>(), BillReminders.reminded(null, null))
    assertEquals(setOf(5L, 6L), BillReminders.reminded(null, BillReminders.rung(rung, BillReminder(6, now + hour))))
    var many: String? = null
    for (i in 1L..60L) many = BillReminders.rung(many, BillReminder(i, now + i))
    assertEquals((11L..60L).toSet(), BillReminders.reminded(null, many))
  }

  @Test fun theListIsBounded() {
    var list = emptyList<BillReminder>()
    for (i in 1..(BillReminders.MAX + 10)) list = BillReminders.add(list, BillReminder(i.toLong(), now + i * hour))
    assertEquals(BillReminders.MAX, list.size)
    // The latest-due went: the soonest are kept, since those are the ones a restart must not lose.
    assertEquals((1L..BillReminders.MAX.toLong()).toList(), list.map { it.id })
    assertEquals(BillReminders.MAX, BillReminders.add(list, BillReminder(999, now - hour)).let { l -> assertEquals(999L, l.first().id); l.size })
  }

  @Test fun aRestartArmsFutureRemindersAtTheirTimeAndOnesMissedWhileOffSoon() {
    val list = listOf(
      BillReminder(1, now + 10 * hour),   // future: at its own time
      BillReminder(2, now - 2 * hour),     // passed while the phone was off: a minute from now
      BillReminder(3, now - 25 * hour),    // more than a day late: dropped
      BillReminder(4, now),                // exactly now: a minute from now
    )
    assertEquals(
      listOf(BillReminder(1, now + 10 * hour), BillReminder(2, now + BillReminders.SOON_MS), BillReminder(4, now + BillReminders.SOON_MS)),
      BillReminders.toArm(list, now),
    )
    assertEquals(listOf(1L, 2L, 4L), BillReminders.kept(list, now).map { it.id })
    assertEquals(now - 2 * hour, BillReminders.kept(list, now)[1].at)   // the list keeps the real time
  }

  @Test fun reArmingTwiceArmsTheSameThing() {
    val list = listOf(BillReminder(1, now + hour), BillReminder(2, now - hour))
    val kept = BillReminders.kept(list, now)
    assertEquals(BillReminders.toArm(list, now), BillReminders.toArm(kept, now))
  }
}
