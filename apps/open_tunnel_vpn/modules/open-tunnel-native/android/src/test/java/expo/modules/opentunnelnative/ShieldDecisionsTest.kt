package expo.modules.opentunnelnative

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** ShieldLink's pure decisions (ShieldLinkTest also needs TunnelLinkStore, which the JVM harness cannot load). */
class ShieldDecisionsTest {

  @Test
  fun onlyTheExactReaderPackagesGetTheRow() {
    val lookalikes = listOf(
      "com.haroon.Halo", "COM.HAROON.HALO", " com.haroon.halo", "com.haroon.halo ", "com.haroon.halo\u0000", "com.haroon.hal0",
      "com.haroon.halo.debug", "com.haroon.inflow.dev", "com.haroon", "", "com.haroon.opentunnel", "com.opentunnel.open_tunnel_vpn",
      "com.haroon.netlens", "com.haroon.strongroom", "com.haroon.pdfeditor", "com.haroon.aihub",
    )
    for (pkg in lookalikes) assertFalse("'$pkg' read the shield", ShieldLink.shieldReader(arrayOf(pkg)))
    // A shared uid that holds a reader and anything else is refused, in either order.
    assertFalse(ShieldLink.shieldReader(arrayOf("com.haroon.store", "com.haroon.halo")))
    assertFalse(ShieldLink.shieldReader(arrayOf("com.haroon.deputy", "com.haroon.deputy")))
  }

  @Test
  fun rowsAreServedOnlyWhileShieldsIsOnAndHoldThreeNumbers() {
    assertTrue(ShieldLink.shieldRows(null, networkWatched = true).isEmpty())
    assertTrue(ShieldLink.shieldRows(ShieldState(false, false, 5L), networkWatched = true).isEmpty())
    assertTrue(ShieldLink.shieldRows(ShieldState(false, true, 5L), networkWatched = false).isEmpty())
    val row = ShieldLink.shieldRows(ShieldState(true, false, 7L), networkWatched = true).single()
    assertEquals(ShieldLink.SHIELD_COLUMNS.size, row.size)
    assertTrue(row.all { it is Number })
  }

  @Test
  fun untrustedNowIsOneUnlessALiveWatchSawATrustedNetwork() {
    for (watched in listOf(true, false)) {
      for (untrusted in listOf(true, false)) {
        val row = ShieldLink.shieldRows(ShieldState(true, untrusted, 9L), watched).single()
        assertEquals("watched=$watched untrusted=$untrusted", if (untrusted || !watched) 1 else 0, row[1])
      }
    }
  }

  @Test
  fun whileShieldsIsOffNoNetworkStateIsKept() {
    var prev: ShieldState? = null
    for ((i, untrusted) in listOf(true, false, true, true).withIndex()) {
      val step = ShieldLink.next(prev, on = false, untrusted = untrusted, nowMs = 100L + i)
      assertFalse(step.state.untrusted)
      assertFalse(step.ping)
      prev = step.state
    }
  }

  @Test
  fun sinceMovesOnlyWhenTheRowChangesAndTheClockGoingBackIsKeptAsIs() {
    val first = ShieldLink.next(null, on = true, untrusted = true, nowMs = 1_000L)
    assertTrue(first.ping)
    val same = ShieldLink.next(first.state, on = true, untrusted = true, nowMs = 2_000L)
    assertEquals(1_000L, same.state.sinceMs)
    assertFalse(same.ping)
    // A clock set back still starts a new period at the new time; the row never claims a time the phone did not report.
    val trusted = ShieldLink.next(same.state, on = true, untrusted = false, nowMs = 500L)
    assertEquals(500L, trusted.state.sinceMs)
    assertTrue(trusted.ping)
    // Shields off and on again on the same untrusted network is a new period and a new pulse.
    val off = ShieldLink.next(trusted.state, on = false, untrusted = true, nowMs = 3_000L)
    assertFalse(off.ping)
    val on = ShieldLink.next(off.state, on = true, untrusted = true, nowMs = 4_000L)
    assertEquals(4_000L, on.state.sinceMs)
    assertTrue(on.ping)
  }

  @Test
  fun theHealthRowNeverSaysMoreThanTheContract() {
    val row = ShieldLink.healthRows(null).single()
    assertArrayEquals(arrayOf<Any?>("open-tunnel", null, null, "none", null), row)
    assertEquals(ShieldLink.HEALTH_COLUMNS.size, row.size)
  }
}
