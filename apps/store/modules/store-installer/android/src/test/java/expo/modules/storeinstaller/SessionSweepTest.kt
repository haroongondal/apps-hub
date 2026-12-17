package expo.modules.storeinstaller

import expo.modules.storeinstaller.SessionSweep.Info
import org.junit.Assert.assertEquals
import org.junit.Test

class SessionSweepTest {
  @Test fun abandonsOnlyUncommittedSessionsWithNoInstallRunning() {
    val sessions = listOf(
      Info(1, "com.haroon.halo", committed = false), // left by a crash
      Info(2, "com.haroon.inflow", committed = false), // its job is writing it now
      Info(3, "com.haroon.deputy", committed = true), // waiting for the owner's tap
      Info(4, "com.haroon.aihub", committed = null), // Android cannot say
    )
    assertEquals(listOf(1), SessionSweep.toAbandon(sessions, setOf("com.haroon.inflow")))
  }

  @Test fun aSessionWithNoPackageGoesOnlyWhileNothingInstalls() {
    val orphan = listOf(Info(7, null, committed = false))
    assertEquals(listOf(7), SessionSweep.toAbandon(orphan, emptySet()))
    assertEquals(emptyList<Int>(), SessionSweep.toAbandon(orphan, setOf("com.haroon.halo")))
  }

  @Test fun nothingToDoOnAnEmptyList() {
    assertEquals(emptyList<Int>(), SessionSweep.toAbandon(emptyList(), emptySet()))
  }
}
