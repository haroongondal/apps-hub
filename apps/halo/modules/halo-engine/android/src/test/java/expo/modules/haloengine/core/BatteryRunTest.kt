package expo.modules.haloengine.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

// Every number here is made up.
class BatteryRunTest {
  private val t0 = 1_800_000_000_000L
  private val min = 60_000L
  private val hour = 60 * min
  private val noon = 12 * 60

  /** The store as the phone's: by start, newest first. broken is a full or damaged storage. */
  private class Book : ChargeBook {
    val rows = sortedMapOf<Long, Charge>()
    var full = 0L
    var points = 0
    var saves = 0
    var broken = false
    override var cleared = 0

    override fun newest(): Charge? = if (broken) throw IllegalStateException("cannot read") else rows.values.lastOrNull()

    override fun save(charges: List<Charge>, grown: Battery.Step) {
      if (broken) throw IllegalStateException("database or disk is full")
      saves++
      charges.forEach { rows[it.start] = it }
      full += grown.fullMs
      points += grown.points
    }
  }

  private fun r(at: Long, percent: Int, plugged: Boolean = true, temp: Int = 300) = BatteryReading(at, percent, plugged, temp)
  private val on = SettingsBattery(enabled = true)
  private fun BatteryRun.said(x: BatteryReading, minute: Int = noon) = take(x, on, minute, lowTold = false).says.map { it.alert }

  @Test
  fun aFullStorageLosesNoAlarmAndRingsItOnce() {
    val run = BatteryRun(Book().apply { broken = true })
    assertEquals(emptyList<BatteryAlert>(), run.said(r(t0, 60)))
    assertEquals(listOf(BatteryAlert.UNPLUG), run.said(r(t0 + min, 80)))
    assertEquals(listOf(BatteryAlert.HEAT), run.said(r(t0 + 2 * min, 81, temp = 410)))
    assertEquals("once each, saved or not", emptyList<BatteryAlert>(), run.said(r(t0 + 3 * min, 82, temp = 420)))
    assertNotNull("the log can say why", run.take(r(t0 + 4 * min, 83), on, noon, false).failed)
  }

  @Test
  fun whatCouldNotBeSavedIsSavedLater() {
    val book = Book()
    val run = BatteryRun(book)
    run.said(r(t0, 60))
    book.broken = true
    run.said(r(t0 + min, 100))
    run.said(r(t0 + 3 * hour, 100))
    run.said(r(t0 + 3 * hour + min, 100, plugged = false), minute = 20 * 60)
    assertEquals("still the row from before", 60, book.rows[t0]!!.to)
    book.broken = false
    run.said(r(t0 + 9 * hour, 40))
    assertEquals(listOf(t0, t0 + 9 * hour), book.rows.keys.toList())
    val first = book.rows[t0]!!
    assertEquals(t0 + 3 * hour + min, first.end)
    assertEquals(first.fullMs, book.full)
    assertEquals(40, book.points)
    assertTrue("no save when nothing changed", book.saves.let { before -> run.said(r(t0 + 9 * hour + 1000, 40)); book.saves == before })
  }

  @Test
  fun aStoreThatCannotBeReadDoesNotStopTheWatch() {
    val book = Book().apply { broken = true }
    val run = BatteryRun(book)
    assertEquals("the first look after a start", listOf(BatteryAlert.UNPLUG), run.said(r(t0, 85)))
  }

  @Test
  fun aDeletedHistoryStartsTheChargeAgain() {
    val book = Book()
    val run = BatteryRun(book)
    run.said(r(t0, 60))
    book.rows.clear()
    book.cleared++
    run.said(r(t0 + hour, 70))
    assertEquals(listOf(t0 + hour), book.rows.keys.toList())
    assertEquals(70, book.rows.values.single().from)
    assertNull(book.rows.values.single().end)
  }

  @Test
  fun afterAPauseTheFirstReadingIsAgainAFirstLook() {
    val book = Book()
    val run = BatteryRun(book)
    run.said(r(t0, 60))
    run.pause()
    assertEquals("another charge, already above the level", listOf(BatteryAlert.UNPLUG), run.said(r(t0 + 30 * hour, 90)))
    assertEquals(t0, book.rows[t0]!!.end)
  }

  @Test
  fun aRestartedHaloNeitherRepeatsNorLosesTheAlertsOfTheRunningCharge() {
    val book = Book()
    BatteryRun(book).run { said(r(t0, 60)); said(r(t0 + min, 80, temp = 410)) }
    assertEquals("both were given before", emptyList<BatteryAlert>(), BatteryRun(book).said(r(t0 + hour, 85, temp = 420)))
    val quiet = Book()
    BatteryRun(quiet).said(r(t0, 60))
    val back = BatteryRun(quiet)
    assertEquals("both came true while Halo was closed", listOf(BatteryAlert.UNPLUG, BatteryAlert.HEAT), back.said(r(t0 + hour, 85, temp = 420)))
    assertEquals(emptyList<BatteryAlert>(), back.said(r(t0 + hour + min, 86, temp = 420)))
  }

  @Test
  fun theMorningNoteComesOncePerChargeAlsoWithALooseCable() {
    val book = Book()
    val run = BatteryRun(book)
    val morning = 7 * 60
    run.said(r(t0, 85, plugged = false), morning)
    run.said(r(t0 + min, 90), morning)
    run.said(r(t0 + hour, 100), morning)
    assertEquals(listOf(BatteryAlert.MORNING), run.said(r(t0 + 5 * hour, 100, plugged = false), morning))
    run.said(r(t0 + 5 * hour + min, 100), morning)
    assertEquals("the same charge, the cable slipped", emptyList<BatteryAlert>(), run.said(r(t0 + 5 * hour + 2 * min, 100, plugged = false), morning))
    assertEquals(1, book.rows.size)
    // The next night has its own note.
    run.said(r(t0 + 20 * hour, 90), morning)
    run.said(r(t0 + 21 * hour, 100), morning)
    assertEquals(listOf(BatteryAlert.MORNING), run.said(r(t0 + 25 * hour, 100, plugged = false), morning))
  }
}
