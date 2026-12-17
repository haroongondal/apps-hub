package expo.modules.netlenscore

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class CheckClockTest {
  private val t = 1_764_000_000_000L

  @Test fun noWorkerRunMeansNoLastCheck() {
    assertNull(CheckClock.lastCheck(CheckClock.Stamps()))
  }

  @Test fun openingTheAppMovesTheHeartbeatButNotTheLastCheck() {
    val ran = CheckClock.workerRan(CheckClock.Stamps(), t)
    val opened = CheckClock.appOpened(ran, t + 60_000)
    assertEquals(t + 60_000, opened.heartbeatAt)
    assertEquals(t, CheckClock.lastCheck(opened))
    assertNull("opening the app alone is not a check", CheckClock.lastCheck(CheckClock.appOpened(CheckClock.Stamps(), t)))
  }

  @Test fun aWorkerRunMovesBoth() {
    val ran = CheckClock.workerRan(CheckClock.appOpened(CheckClock.Stamps(), t), t + 900_000)
    assertEquals(CheckClock.Stamps(t + 900_000, t + 900_000), ran)
    assertEquals(t + 900_000, CheckClock.lastCheck(ran))
  }
}
