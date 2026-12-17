package expo.modules.haloengine.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** Wave 7: the pulses and reminders run on the wall clock, which the owner or the network can set back. */
class ClockChangeTest {
  private val t = 1_800_000_000_000L
  private val day = 24 * 60 * 60_000L

  // The clock was set back a day after a red pulse: the last pulse now reads as a day in the future.
  @Test fun aClockSetBackDoesNotSilenceTheRedPulseUntilItCatchesUp() {
    val first = LinkPulse.step(PulseState(), shield = true, waiting = true, quiet = false, now = t)
    assertEquals(PulseKind.SHIELD, first.show)
    val second = LinkPulse.step(first.state, shield = true, waiting = true, quiet = false, now = first.nextAt!!)
    assertEquals(PulseKind.WAITING, second.show)
    val back = t - day
    val st = LinkPulse.step(second.state, shield = true, waiting = true, quiet = false, now = back)
    assertEquals(PulseKind.SHIELD, st.show)
    assertTrue("next check within five minutes, not a day", st.nextAt!! - back <= LinkPulse.SHIELD_EVERY_MS)
    val w = LinkPulse.step(st.state, shield = true, waiting = true, quiet = false, now = st.nextAt!!)
    assertEquals(PulseKind.WAITING, w.show)
  }

  @Test fun aClockSetBackDoesNotHoldReminderFlashesUntilItCatchesUp() {
    val r = NotifyRules("com.haroon.halo")
    val s = SettingsNotify(reminderMin = 5)
    val noon = 12 * 60
    r.onPosted(PostedNote("k", "com.chat", false, 3, false, null, t), s, noon, t)
    val back = t - day
    assertTrue("the next reminder is due within one period, not a day", r.nextReminderAtMs(s, back)!! - back <= 5 * 60_000L)
    assertEquals(1, r.dueReminders(s, noon, back + 5 * 60_000L).size)
    assertTrue(r.dueReminders(s, noon, back + 5 * 60_000L + 1).isEmpty())
  }
}
