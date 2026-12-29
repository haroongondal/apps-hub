package expo.modules.haloengine.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ComebackTest {
  private val t0 = 1_800_000_000_000L
  private val minute = 60_000L
  private fun step(s: RunState, now: Long, wanted: Boolean = true, ends: List<ProcessEnd> = emptyList()) = Comeback.decide(wanted, ends, s, now).step

  private fun lowMemory(at: Long) = ProcessEnd(at, byPerson = false)
  private fun byPerson(at: Long) = ProcessEnd(at, byPerson = true)

  @Test fun closedForLowMemoryItComesBack() {
    assertEquals(ComebackStep.START, step(RunState(startedAt = t0), t0 + 10 * minute))
  }

  @Test fun theThreeCloseDownsOfTheReviewAllComeBack() {
    // Closed at 11:42, 11:52 and 11:55 on the day of the review.
    var s = RunState(startedAt = t0)
    for (at in listOf(42L, 52L, 55L)) {
      val now = t0 + at * minute
      assertEquals("closed at 11:$at", ComebackStep.START, step(s, now))
      s = Comeback.tried(s, now).copy(startedAt = now + 200)
    }
  }

  @Test fun itNeverComesBackAfterThePersonSwitchedItOff() {
    val running = RunState(startedAt = t0)
    assertEquals("every switch is off", ComebackStep.OFF, step(running, t0 + minute, wanted = false))
    assertEquals("Stop was pressed", ComebackStep.OFF, step(running.copy(stopped = true), t0 + minute))
    assertEquals("Stop holds for days", ComebackStep.OFF, step(running.copy(stopped = true), t0 + 5 * 24 * 60 * minute))
  }

  @Test fun closedByThePersonInTheSystemItStaysOffAndSaysSo() {
    assertEquals(ComebackStep.TELL, step(RunState(personOnAt = t0, startedAt = t0), t0 + 2 * minute, ends = listOf(byPerson(t0 + minute))))
  }

  @Test fun aLaterLowMemoryEndDoesNotHideThatThePersonClosedIt() {
    val on = RunState(personOnAt = t0, startedAt = t0)
    val newestFirst = listOf(lowMemory(t0 + 5 * minute), byPerson(t0 + minute))
    assertEquals(ComebackStep.TELL, step(on, t0 + 6 * minute, ends = newestFirst))
    assertEquals("the other order", ComebackStep.TELL, step(on, t0 + 6 * minute, ends = listOf(byPerson(t0 + 5 * minute), lowMemory(t0 + minute))))
    assertEquals("only low memory", ComebackStep.START, step(on, t0 + 6 * minute, ends = listOf(lowMemory(t0 + 5 * minute), lowMemory(t0 + minute))))
  }

  @Test fun switchingItOnAgainOutweighsAnEarlierClose() {
    val closed = Comeback.decide(true, listOf(byPerson(t0 + minute)), RunState(personOnAt = t0, startedAt = t0), t0 + 2 * minute).state
    val on = Comeback.byPerson(closed, t0 + 3 * minute).copy(startedAt = t0 + 3 * minute)
    val ends = listOf(lowMemory(t0 + 5 * minute), byPerson(t0 + minute))
    assertEquals("low memory, switched on, closed by the person", ComebackStep.START, step(on, t0 + 6 * minute, ends = ends))
    assertEquals("closed by the person once more", ComebackStep.TELL, step(on, t0 + 8 * minute, ends = listOf(byPerson(t0 + 7 * minute)) + ends))
  }

  @Test fun theCloseIsRememberedAfterTheSystemForgotIt() {
    // Android keeps only the newest ends, so the record of the close is pushed out by later ones.
    val first = Comeback.decide(true, listOf(byPerson(t0 + minute)), RunState(personOnAt = t0, startedAt = t0), t0 + 2 * minute)
    assertEquals(ComebackStep.TELL, first.step)
    val later = List(16) { lowMemory(t0 + (40L - it) * minute) }
    assertEquals(ComebackStep.TELL, step(first.state, t0 + 41 * minute, ends = later))
  }

  @Test fun everyWayOfTurningItOnClearsStopAndTheCount() {
    val s = Comeback.byPerson(RunState(stopped = true, startedAt = t0, tries = listOf(t0), told = true, closed = true), t0 + minute)
    assertEquals(RunState(startedAt = t0, personOnAt = t0 + minute), s)
  }

  @Test fun aCloseFromBeforeThePersonSwitchedItOnDoesNotCount() {
    // A restart of the phone leaves no record of its own, so the newest record can be from before the person switched it on.
    assertEquals(ComebackStep.START, step(RunState(personOnAt = t0, startedAt = t0), t0 + minute, ends = listOf(byPerson(t0 - minute))))
  }

  @Test fun itNeverLoops() {
    var s = RunState(startedAt = t0)
    var starts = 0
    for (second in 1..3_000) {
      val now = t0 + second * 1_000L
      if (step(s, now) != ComebackStep.START) continue
      starts++
      s = Comeback.tried(s, now).copy(startedAt = now)
    }
    assertEquals("one start a second for 50 minutes", Comeback.MAX_TRIES, starts)
    assertEquals(ComebackStep.TELL, step(s, t0 + 3_001_000L))
  }

  @Test fun anHourLaterItMayTryAgain() {
    val full = (1..Comeback.MAX_TRIES).fold(RunState()) { s, i -> Comeback.tried(s, t0 + i * minute).copy(startedAt = t0 + i * minute) }
    assertEquals(ComebackStep.TELL, step(full, t0 + 10 * minute))
    assertEquals(ComebackStep.START, step(full, t0 + 2 * minute + Comeback.WINDOW_MS))
    assertTrue("old tries are dropped", Comeback.tried(full, t0 + 3 * Comeback.WINDOW_MS).tries.size == 1)
  }

  @Test fun aStartThatNeverRanIsNotTriedAgainInSilence() {
    val s = Comeback.tried(RunState(startedAt = t0), t0 + minute)
    assertEquals("the start is on its way", ComebackStep.WAIT, step(s, t0 + minute + 500))
    assertEquals("a check 15 minutes later finds it never ran", ComebackStep.TELL, step(s, t0 + 16 * minute))
  }

  @Test fun aClockThatWentBackDoesNotBlockIt() {
    val s = Comeback.tried(RunState(), t0).copy(startedAt = t0)
    assertEquals(ComebackStep.START, step(s, t0 - 24 * 60 * minute))
  }

  @Test fun onlySwitchingSomethingOnUndoesStop() {
    val on = Settings()
    assertFalse("a thicker line is not a switch", on.copy(params = SettingsParams(thickness = 20.0)).turnsOn(on))
    assertFalse("switching off", on.copy(enabled = false).turnsOn(on))
    assertTrue(on.turnsOn(on.copy(enabled = false)))
    assertTrue("the always-on screen", on.copy(aod = SettingsAod(enabled = true)).turnsOn(on))
    assertTrue("one off and one on", on.copy(enabled = false, aod = SettingsAod(enabled = true)).turnsOn(on))
  }

  @Test
  fun thePhonesOwnCleanUpIsNotThePersonClosingHalo() {
    // As recorded on the phone: at lock with reason "user requested" and any sub-reason, from Recents with "other".
    for (d in listOf("LockScreenClean", "stop com.haroon.halo due to LockScreenClean", "OneKeyClean")) {
      assertFalse(d, Comeback.closeWasByPerson(userRequested = true, d))
      assertFalse(d, Comeback.closeWasByPerson(userRequested = false, d))
      assertEquals("it comes back", ComebackStep.START, step(RunState(personOnAt = t0, startedAt = t0), t0 + 2 * minute, ends = listOf(ProcessEnd(t0 + minute, Comeback.closeWasByPerson(true, d)))))
    }
    assertTrue(Comeback.closeWasByPerson(userRequested = true, "stop com.haroon.halo due to from pid 1234"))
    assertTrue(Comeback.closeWasByPerson(userRequested = true, null))
    assertEquals(null, Comeback.cleanUp("depends on provider com.example.other"))
  }
}
