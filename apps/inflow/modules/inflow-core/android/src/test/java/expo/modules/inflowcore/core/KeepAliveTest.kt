package expo.modules.inflowcore.core

import expo.modules.inflowcore.core.KeepAlive.Action
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class KeepAliveTest {
  private val now = 1_800_000_000_000L
  private val min = 60_000L

  private fun decide(
    lastGmail: Long? = now, lastAi: Long? = now, allowed: Boolean = true, connected: Boolean = true, aiOn: Boolean = true, gmailOn: Boolean = true,
  ) = KeepAlive.decide(now, lastGmail, lastAi, allowed, connected, aiOn, gmailOn)

  @Test fun allWellDoesNothing() {
    assertEquals(emptySet<Action>(), decide())
  }

  @Test fun aListenerThatIsAllowedButNotConnectedIsAskedForAgain() {
    assertEquals(setOf(Action.REBIND), decide(connected = false))
  }

  @Test fun noRebindWithoutNotificationAccess() {
    assertEquals(emptySet<Action>(), decide(allowed = false, connected = false))
    assertEquals(emptySet<Action>(), decide(allowed = false, connected = true))
  }

  // Lead ruling: with access revoked, Gmail and the AI batch run only while Inflow is open, as before the keep-alive.
  @Test fun withoutNotificationAccessNeitherGmailNorTheAiBatchRuns() {
    assertEquals(emptySet<Action>(), decide(lastGmail = null, lastAi = null, allowed = false, connected = false))
    assertEquals(emptySet<Action>(), decide(lastGmail = now - 5 * 60 * min, lastAi = now - 5 * 60 * min, allowed = false, connected = true))
    assertEquals(setOf(Action.GMAIL, Action.AI), decide(lastGmail = null, lastAi = null, allowed = true, connected = true))
  }

  @Test fun gmailRunsOnlyWhenItsLastRunIsAtLeastFifteenMinutesOld() {
    assertEquals(emptySet<Action>(), decide(lastGmail = now - 14 * min))
    assertEquals(setOf(Action.GMAIL), decide(lastGmail = now - 15 * min))
    assertEquals(setOf(Action.GMAIL), decide(lastGmail = now - 5 * 60 * min))
    assertEquals(setOf(Action.GMAIL), decide(lastGmail = null))
  }

  @Test fun theAiBatchRunsOnlyWhenItsLastRunIsAtLeastThirtyMinutesOld() {
    assertEquals(emptySet<Action>(), decide(lastAi = now - 29 * min))
    assertEquals(setOf(Action.AI), decide(lastAi = now - 30 * min))
    assertEquals(setOf(Action.AI), decide(lastAi = null))
  }

  @Test fun aSwitchedOffOrSignedOutSideNeverRuns() {
    assertEquals(emptySet<Action>(), decide(lastGmail = null, gmailOn = false))
    assertEquals(emptySet<Action>(), decide(lastAi = null, aiOn = false))
    assertEquals(setOf(Action.REBIND), decide(lastGmail = null, lastAi = null, connected = false, aiOn = false, gmailOn = false))
  }

  @Test fun aLastRunInTheFutureCountsAsDue() {
    assertEquals(setOf(Action.GMAIL, Action.AI), decide(lastGmail = now + 60 * min, lastAi = now + 1))
  }

  @Test fun allThreeAtOnceAfterAKill() {
    assertEquals(setOf(Action.REBIND, Action.GMAIL, Action.AI), decide(lastGmail = now - 4 * 60 * min, lastAi = now - 4 * 60 * min, connected = false))
  }

  @Test fun theNextFireIsAboutThreeHoursOnAndTheWaitStaysInsideABackgroundReceiversLimit() {
    assertEquals(now + 3 * 60 * min, KeepAlive.nextAt(now))
    assertTrue(KeepAlive.WAIT_MS in 1_000L..30_000L)
    // The keep-alive never asks for a run the runners would refuse as early: AiRunner's own check is 29 minutes, GmailSync's period 15.
    assertTrue(KeepAlive.AI_DUE_MS >= 29 * min && KeepAlive.GMAIL_DUE_MS >= 15 * min)
  }
}
