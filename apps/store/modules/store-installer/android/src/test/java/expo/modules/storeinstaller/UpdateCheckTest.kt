package expo.modules.storeinstaller

import expo.modules.storeinstaller.UpdateCheck.Next
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class UpdateCheckTest {
  @Test fun readsOnlyA200() {
    assertEquals(Next.READ, UpdateCheck.afterStatus(200))
    assertEquals(Next.WAIT, UpdateCheck.afterStatus(204))
    assertEquals(Next.WAIT, UpdateCheck.afterStatus(304))
  }

  @Test fun aRefusedTokenWaitsForTheNextPeriodInsteadOfRetrying() {
    for (code in listOf(400, 401, 403, 404, 410)) assertEquals("$code", Next.WAIT, UpdateCheck.afterStatus(code))
  }

  @Test fun retriesOnlyWhatCanChangeSoon() {
    for (code in listOf(408, 429, 500, 502, 503, 599)) assertEquals("$code", Next.RETRY, UpdateCheck.afterStatus(code))
    assertEquals(Next.WAIT, UpdateCheck.afterStatus(-1))
    assertEquals(Next.WAIT, UpdateCheck.afterStatus(600))
  }

  @Test fun bothTimeoutsAreSetAndEndBeforeWorkManagerStopsTheWorker() {
    assertTrue(UpdateCheck.CONNECT_MS > 0 && UpdateCheck.READ_MS > 0)
    assertTrue(UpdateCheck.CONNECT_MS + UpdateCheck.READ_MS < 10 * 60_000)
  }
}
