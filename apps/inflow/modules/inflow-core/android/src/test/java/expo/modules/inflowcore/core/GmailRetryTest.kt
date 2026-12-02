package expo.modules.inflowcore.core

import expo.modules.inflowcore.core.GmailRetry.Outcome
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

// G3: an email that failed to download is tried again on the next 3 syncs, then given up and counted.
class GmailRetryTest {
  private val v = 11L

  @Test fun aFailedEmailIsTriedOnTheNextThreeSyncsThenCountedOnce() {
    var (p, given) = GmailRetry.next(null, v, failed = listOf(42L))
    assertEquals(0, given)
    var total = 0
    for (sync in 1..3) {
      assertEquals("sync $sync", listOf(42L), GmailRetry.due(p, v))
      val r = GmailRetry.next(p, v, retried = mapOf(42L to Outcome.FAILED))
      p = r.first; total += r.second
    }
    assertEquals(1, total)
    assertTrue(GmailRetry.due(p, v).isEmpty())
    assertNull(GmailRetry.format(mapOf("q" to p)))
  }

  @Test fun aRetryThatWorksOrFindsTheEmailGoneIsNotCounted() {
    val p = GmailRetry.next(null, v, failed = listOf(5L, 6L, 7L)).first
    val (after, given) = GmailRetry.next(p, v, retried = mapOf(5L to Outcome.READ, 6L to Outcome.DROPPED, 7L to Outcome.FAILED))
    assertEquals(0, given)
    assertEquals(mapOf(7L to 1), after.tries)
  }

  @Test fun aNewFailureInALaterBatchDoesNotResetAnOlderOnesTries() {
    val p = GmailRetry.next(GmailRetry.Pending(v, mapOf(3L to 2)), v, failed = listOf(3L, 9L)).first
    assertEquals(mapOf(3L to 2, 9L to 0), p.tries)
  }

  @Test fun anotherMailboxStartsOverWithNothingDue() {
    val p = GmailRetry.Pending(v, mapOf(3L to 1))
    assertTrue(GmailRetry.due(p, 12L).isEmpty())
    assertEquals(emptyMap<Long, Int>(), GmailRetry.next(p, 12L).first.tries)
  }

  @Test fun theStateSurvivesARestartAndBadMetaIsEmpty() {
    val all = mapOf("@ubl.com.pk" to GmailRetry.Pending(v, mapOf(42L to 2, 7L to 0)), "alfalah" to GmailRetry.Pending(3L, emptyMap()))
    val json = GmailRetry.format(all)!!
    assertEquals(mapOf("@ubl.com.pk" to GmailRetry.Pending(v, mapOf(42L to 2, 7L to 0))), GmailRetry.parse(json))
    assertEquals(emptyMap<String, GmailRetry.Pending>(), GmailRetry.parse("{not json"))
    assertEquals(emptyMap<String, GmailRetry.Pending>(), GmailRetry.parse(null))
  }
}
