package expo.modules.haloengine.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

// Every number here is made up.
class BatteryTest {
  private val t0 = 1_800_000_000_000L
  private val min = 60_000L
  private val hour = 60 * min
  private val noon = 12 * 60

  private fun r(at: Long, percent: Int, plugged: Boolean = true, temp: Int = 300, mah: Double? = null) = BatteryReading(at, percent, plugged, temp, mah)

  /** Runs readings the way the watch does; the first one is the first look of a process. */
  private fun run(vararg readings: BatteryReading, from: Charge? = null, live: Boolean = false): List<Battery.Step> {
    var last = from
    var seen = live
    return readings.map { x -> Battery.step(last, x, seen).also { s -> last = s.open ?: s.closed ?: last; seen = true } }
  }

  @Test
  fun theCounterIsReadInThousandthsOrMillionthsAndNothingElse() {
    assertEquals(3600.0, Battery.mah(3_600, 72)!!, 0.0)
    assertEquals(3600.0, Battery.mah(3_600_000, 72)!!, 0.0)
    assertNull("at 20% or less a small error is a big one", Battery.mah(1_000_000, 20))
    for (bad in listOf(0L, -5L, 300L, 100_000L, 90_000_000L, Long.MIN_VALUE)) assertNull("$bad", Battery.mah(bad, 50))
    assertNull(Battery.mah(null, 50))
  }

  @Test
  fun theChargingSpeedIsOnlyGivenWhenTheUnitIsClear() {
    assertEquals(8.0, Battery.watts(2_000_000, 4_000)!!, 0.001)
    assertEquals("some phones count current down while charging", 8.0, Battery.watts(-2_000_000, 4_000)!!, 0.001)
    assertEquals("thousandths", 8.0, Battery.watts(2_000, 4_000)!!, 0.001)
    assertNull("a trickle in one unit is a flood in the other", Battery.watts(12_000, 4_000))
    assertNull(Battery.watts(0, 4_000))
    assertNull(Battery.watts(Long.MIN_VALUE, 4_000))
    assertNull(Battery.watts(2_000_000, 0))
  }

  @Test
  fun aChargeKeepsItsRangeItsHottestMomentAndItsHoursFullAndHot() {
    val steps = run(r(t0, 60), r(t0 + 10 * min, 80, temp = 410), r(t0 + 20 * min, 100, temp = 390), r(t0 + 5 * hour, 100), r(t0 + 5 * hour + 20 * min, 100, plugged = false))
    val c = steps.last().closed!!
    assertEquals(listOf(60, 100, 410), listOf(c.from, c.to, c.hottest))
    assertEquals(t0 + 5 * hour + 20 * min, c.end)
    assertEquals("from the first 100% to the unplugging", 5 * hour, c.fullMs)
    assertEquals(10 * min, c.hotMs)
    assertEquals("the day gets the same totals", c.fullMs, steps.sumOf { it.fullMs })
    assertEquals(c.hotMs, steps.sumOf { it.hotMs })
    assertEquals(40, steps.sumOf { it.points })
    assertNull(steps.last().open)
  }

  @Test
  fun aSilentGapCountsAsFullButOnlyShortlyAsHot() {
    // At 100% the phone sleeps and sends nothing for hours; a temperature from hours ago says nothing.
    val s = run(r(t0, 100, temp = 420), r(t0 + 6 * hour, 100, temp = 300)).last()
    assertEquals(6 * hour, s.fullMs)
    assertEquals(Battery.HOT_GAP_MS, s.hotMs)
  }

  @Test
  fun aClockSetBackOrAYearAheadAddsNothingAbsurd() {
    assertEquals(0L, run(r(t0, 100), r(t0 - hour, 100)).last().fullMs)
    assertTrue(run(r(t0, 100), r(t0 + 9000 * hour, 100)).last().fullMs <= 24 * hour)
  }

  @Test
  fun afterHaloWasClosedTheSameChargeGoesOnAndAnotherOneIsNew() {
    val open = run(r(t0, 50), r(t0 + 30 * min, 70)).last().open!!
    val same = run(r(t0 + hour, 85), from = open).last()
    assertNull(same.closed)
    assertEquals(50, same.open!!.from)
    val other = run(r(t0 + 5 * hour, 40), from = open).last()
    assertEquals("all Halo knows is when it last looked", t0 + 30 * min, other.closed!!.end)
    assertEquals(40, other.open!!.from)
    val gone = run(r(t0 + 5 * hour, 60, plugged = false), from = open).last()
    assertEquals(t0 + 30 * min, gone.closed!!.end)
    assertEquals("no time is added for hours nobody watched", 0L, gone.fullMs + gone.hotMs)
  }

  @Test
  fun aLooseCableIsOneCharge() {
    val s = run(r(t0, 78), r(t0 + min, 80), r(t0 + 2 * min, 80, plugged = false), r(t0 + 3 * min, 80), r(t0 + 4 * min, 81))
    assertEquals(t0, s.last().open!!.start)
    assertEquals(78, s.last().open!!.from)
    val later = run(r(t0, 78), r(t0 + min, 80), r(t0 + 2 * min, 80, plugged = false), r(t0 + 30 * min, 80))
    assertEquals("half an hour later it is a new one", t0 + 30 * min, later.last().open!!.start)
  }

  @Test
  fun theSizeIsMeasuredFromOnePercentStepToAnother() {
    val s = run(
      r(t0, 15, mah = null), r(t0 + min, 20), r(t0 + 2 * min, 21, mah = 1050.0), r(t0 + 3 * min, 21, mah = 1070.0),
      r(t0 + 60 * min, 80, mah = 4000.0), r(t0 + 61 * min, 80, mah = 4030.0),
    ).last().open!!
    assertEquals(59, s.points)
    assertEquals(2950.0, s.gainedMah!!, 0.001)
    assertTrue("the counter moved inside one percent, so it is no copy of the percentage", s.moved)
  }

  @Test
  fun aCounterThatOnlyFollowsThePercentageIsMarked() {
    val s = run(r(t0, 30, mah = 1500.0), r(t0 + min, 31, mah = 1550.0), r(t0 + 2 * min, 31, temp = 320, mah = 1550.0), r(t0 + 3 * min, 80, mah = 4000.0)).last().open!!
    assertFalse(s.moved)
    assertEquals(49, s.points)
  }

  @Test
  fun aChargeThatNeverStepsHasNoSize() {
    val s = run(r(t0, 80, mah = 4000.0), r(t0 + min, 80, mah = 4010.0)).last().open!!
    assertNull(s.gainedMah)
    assertEquals(0, s.points)
  }

  // Alerts

  private val on = SettingsBattery(enabled = true)
  private fun says(s: SettingsBattery, step: Battery.Step, x: BatteryReading, minute: Int = noon, lowTold: Boolean = false) = Battery.alerts(s, step, x, minute, lowTold)

  /** The alerts of a run, each reading marked as told the way the watch does. */
  private fun told(s: SettingsBattery, vararg readings: BatteryReading, minute: Int = noon): List<Pair<Int, BatterySay>> {
    var last: Charge? = null
    val out = ArrayList<Pair<Int, BatterySay>>()
    readings.forEachIndexed { i, x ->
      val step = Battery.step(last, x, live = i > 0)
      val say = says(s, step, x, minute)
      out += say.map { i to it }
      last = Battery.marked(step.open, say) ?: step.closed ?: last
    }
    return out
  }

  @Test
  fun theUnplugAlarmComesOncePerCharge() {
    val t = told(on, r(t0, 60), r(t0 + min, 79), r(t0 + 2 * min, 80), r(t0 + 3 * min, 81), r(t0 + 4 * min, 100), r(t0 + 5 * min, 100, plugged = false))
    assertEquals(listOf(2 to BatterySay(BatteryAlert.UNPLUG, loud = true)), t)
    assertEquals("a jump over the level still counts", 1, told(on, r(t0, 60), r(t0 + min, 92)).size)
    assertEquals("a loose cable does not ring twice", 1, told(on, r(t0, 60), r(t0 + min, 80), r(t0 + 2 * min, 80, plugged = false), r(t0 + 3 * min, 80), r(t0 + 4 * min, 82)).size)
    assertEquals("plugged in above the level while Halo watched: they know", 0, told(on, r(t0, 85, plugged = false), r(t0 + min, 85), r(t0 + 2 * min, 90)).size)
    assertEquals("the next charge rings again", 2, told(on, r(t0, 60), r(t0 + min, 80), r(t0 + 2 * min, 80, plugged = false), r(t0 + 9 * hour, 50), r(t0 + 10 * hour, 80)).size)
    assertEquals(0, told(on.copy(unplugOn = false), r(t0, 60), r(t0 + min, 80)).size)
  }

  @Test
  fun aChargeHaloDidNotSeeBeginStillRingsOnceAboveTheLevel() {
    // The phone closed Halo in the evening; it comes back at 85% on the cable and knows nothing of this charge.
    val t = told(on, r(t0, 85), r(t0 + min, 86), r(t0 + 2 * min, 100))
    assertEquals(listOf(0 to BatterySay(BatteryAlert.UNPLUG, loud = true)), t)
    assertEquals("below the level it rings when the level comes", listOf(1), told(on, r(t0, 70), r(t0 + min, 80), r(t0 + 2 * min, 81)).map { it.first })
    val old = Charge(start = t0 - 30 * hour, lastAt = t0 - 29 * hour, from = 50, to = 60, lastPercent = 60, lastTemp = 300, hottest = 300)
    assertEquals("also when an older charge was left open", 1, says(on, Battery.step(old, r(t0, 90), live = false), r(t0, 90)).size)
    val rung = Charge(start = t0 - hour, lastAt = t0 - min, from = 50, to = 85, lastPercent = 85, lastTemp = 300, hottest = 300, unplugTold = true)
    assertEquals("the same charge, rung before Halo was closed", 0, says(on, Battery.step(rung, r(t0, 86), live = false), r(t0, 86)).size)
  }

  @Test
  fun quietHoursTakeTheSoundAndKeepTheNote() {
    assertEquals(listOf(1 to BatterySay(BatteryAlert.UNPLUG, loud = false)), told(on, r(t0, 60), r(t0 + min, 80), minute = 2 * 60))
    val open = on.copy(quiet = SettingsQuiet(on = false, start = "23:00", end = "07:00"))
    assertTrue(told(open, r(t0, 60), r(t0 + min, 80), minute = 2 * 60).single().second.loud)
  }

  @Test
  fun heatWarnsOncePerChargeAndOnlyWhileCharging() {
    val t = told(on.copy(unplugOn = false), r(t0, 60, temp = 399), r(t0 + min, 61, temp = 400), r(t0 + 2 * min, 62, temp = 390), r(t0 + 3 * min, 63, temp = 430))
    assertEquals(listOf(1 to BatterySay(BatteryAlert.HEAT, loud = true)), t)
    assertEquals(0, told(on, r(t0, 60, plugged = false, temp = 450), r(t0 + min, 59, plugged = false, temp = 450)).size)
  }

  @Test
  fun theLowReminderIsOffUntilAskedForAndComesOncePerRunDown() {
    val x = r(t0, 20, plugged = false)
    val none = Battery.step(null, x, live = true)
    assertEquals(emptyList<BatterySay>(), says(on, none, x))
    val low = on.copy(lowOn = true)
    assertEquals(listOf(BatterySay(BatteryAlert.LOW, loud = true)), says(low, none, x))
    assertEquals(emptyList<BatterySay>(), says(low, none, x, lowTold = true))
    assertTrue("still told while it stays low", Battery.lowTold(true, r(t0, 22, plugged = false)))
    assertFalse("the charger clears it", Battery.lowTold(true, r(t0, 15)))
    assertFalse("so does a higher level", Battery.lowTold(true, r(t0, 26, plugged = false)))
  }

  @Test
  fun theMorningNoteNeedsTwoHoursFullAndAMorning() {
    fun night(full: Long, minute: Int, live: Boolean = true): List<BatterySay> {
      val open = Charge(start = t0, lastAt = t0, from = 50, to = 100, lastPercent = 100, lastTemp = 300, hottest = 300, fullMs = full, unplugTold = true)
      val x = r(t0 + min, 100, plugged = false)
      return says(on, Battery.step(open, x, live), x, minute)
    }
    assertEquals(listOf(BatterySay(BatteryAlert.MORNING, loud = false)), night(5 * hour, 7 * 60 + 30))
    assertEquals(0, night(hour, 7 * 60 + 30).size)
    assertEquals("an evening charge is no night", 0, night(5 * hour, 20 * 60).size)
  }

  // Notes that have to go

  private val all = on.copy(lowOn = true)
  private val hot = r(t0, 85, temp = 410)

  @Test
  fun theHeatNoteGoesOnceTheBatteryIsClearlyCooler() {
    fun gone(temp: Int, s: SettingsBattery = all) = BatteryAlert.HEAT in Battery.stale(s, r(t0, 60, temp = temp))
    assertEquals("a tenth below the warning would flicker", listOf(false, false, false, true, true), listOf(410, 399, 381, 380, 330).map { gone(it) })
    assertTrue("the gap follows Warn at", gone(410, all.copy(heatAt = 45)))
    assertFalse(gone(440, all.copy(heatAt = 45)))
    assertTrue("the cable is out", BatteryAlert.HEAT in Battery.stale(all, r(t0, 60, plugged = false, temp = 410)))
    val t = told(on.copy(unplugOn = false), r(t0, 60, temp = 410), r(t0 + min, 61, temp = 330), r(t0 + 2 * min, 62, temp = 420))
    assertEquals("gone in between, and still once per charge", listOf(0), t.map { it.first })
  }

  @Test
  fun theUnplugNoteStaysWhileItIsTrueAndGoesWithAHigherLimit() {
    fun gone(s: SettingsBattery, x: BatteryReading) = BatteryAlert.UNPLUG in Battery.stale(s, x)
    assertFalse(gone(all, r(t0, 80)))
    assertFalse(gone(all, r(t0, 100)))
    assertTrue("the limit went above the level", gone(all.copy(unplugAt = 90), r(t0, 85)))
    assertTrue("the cable is out", gone(all, r(t0, 85, plugged = false)))
  }

  @Test
  fun theLowNoteGoesWithTheChargerOrAHigherLevel() {
    fun gone(x: BatteryReading) = BatteryAlert.LOW in Battery.stale(all, x)
    assertFalse(gone(r(t0, 20, plugged = false)))
    assertFalse(gone(r(t0, 25, plugged = false)))
    assertTrue(gone(r(t0, 15)))
    assertTrue("charged while Halo was closed", gone(r(t0, 60, plugged = false)))
  }

  @Test
  fun aSwitchTakesItsOwnNoteAndTheWatchTakesAll() {
    assertEquals("everything on and the battery hot and full enough", listOf(BatteryAlert.LOW), Battery.stale(all, hot))
    for (x in listOf(hot, null)) {
      val left = Battery.stale(all, x)
      assertEquals(listOf(BatteryAlert.UNPLUG), Battery.stale(all.copy(unplugOn = false), x) - left)
      assertEquals(listOf(BatteryAlert.HEAT), Battery.stale(all.copy(heatOn = false), x) - left)
      assertEquals(listOf(BatteryAlert.MORNING), Battery.stale(all.copy(morning = false), x) - left)
      assertEquals(BatteryAlert.entries, Battery.stale(all.copy(enabled = false), x))
    }
    assertEquals("before the first reading a note that may be true stays", emptyList<BatteryAlert>(), Battery.stale(all, null))
    assertEquals(listOf(BatteryAlert.LOW), Battery.stale(on, null))
  }

  @Test
  fun aNoteJustGivenIsNeverStale() {
    for (temp in 340..520 step 5) for (percent in 1..100) for (plugged in listOf(true, false)) {
      val x = r(t0, percent, plugged, temp)
      val given = says(all, Battery.step(null, x, live = false), x).map { it.alert }
      assertEquals("$x", emptySet<BatteryAlert>(), given intersect Battery.stale(all, x).toSet())
    }
  }

  @Test
  fun aSaveIsOnlyWorthItWhenSomethingShownChanged() {
    val a = run(r(t0, 60, temp = 301)).last().open!!
    assertFalse(Battery.worthSaving(a, Battery.step(a, r(t0 + 5_000, 60, temp = 304), true).open!!))
    assertTrue(Battery.worthSaving(a, Battery.step(a, r(t0 + 5_000, 61, temp = 301), true).open!!))
    assertTrue(Battery.worthSaving(a, Battery.step(a, r(t0 + 5_000, 60, temp = 312), true).open!!))
    assertTrue(Battery.worthSaving(a, a.copy(unplugTold = true)))
    assertTrue(Battery.worthSaving(null, a))
    assertNotNull(a)
  }

  @Test
  fun theBatteryAloneKeepsHaloRunning() {
    val off = Settings(enabled = false, notify = SettingsNotify(enabled = false))
    assertFalse(off.serviceWanted)
    assertTrue("with the lights off", off.copy(battery = on).serviceWanted)
    assertTrue("switching it on ends a Stop", off.copy(battery = on).turnsOn(off))
  }
}
