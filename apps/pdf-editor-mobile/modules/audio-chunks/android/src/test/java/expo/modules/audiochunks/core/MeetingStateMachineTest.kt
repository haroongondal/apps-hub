package expo.modules.audiochunks.core

import kotlin.random.Random
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Seeded state-machine test of a meeting's clock and the service's start commands: random silenced spans (a call or
 * another app taking the mic), repeats, reads at any time, a stop from the app or from the notification, and starts of the
 * service after it. A simple model is kept beside the real code and the two are compared after every step.
 */
class MeetingStateMachineTest {
  @Test fun theClockAgreesWithAModelAndNeverRunsBackwards() {
    for (seed in 1..500) {
      val r = Random(seed)
      val start = r.nextLong(0, 1_000_000)
      val clock = MeetingClock(start)
      var now = start
      var stoppedAt: Long? = null
      var silencedSince: Long? = null
      var silencedTotal = 0L
      var lastElapsed = 0L
      var lastSilenced = 0L
      repeat(200) {
        now += r.nextLong(0, 120_000)
        when (r.nextInt(6)) {
          0, 1 -> {
            val on = r.nextBoolean()
            clock.setSilenced(on, now)
            if (stoppedAt == null) {
              if (on && silencedSince == null) silencedSince = now
              if (!on) silencedSince?.let { silencedTotal += now - it; silencedSince = null }
            }
          }
          2 -> if (r.nextInt(8) == 0) {
            clock.stop(now)
            if (stoppedAt == null) {
              silencedSince?.let { silencedTotal += now - it; silencedSince = null }
              stoppedAt = now
            }
          }
          else -> Unit
        }
        val end = stoppedAt ?: now
        val elapsed = clock.elapsedMs(now)
        val silenced = clock.silencedMs(now)
        val at = "seed $seed at ${now - start} ms"
        assertEquals(at, end - start, elapsed)
        assertEquals(at, silencedTotal + (silencedSince?.let { end - it } ?: 0L), silenced)
        assertEquals(at, silencedSince != null, clock.silenced)
        assertTrue("$at: silenced longer than the meeting", silenced in 0..elapsed)
        assertTrue("$at: time went back", elapsed >= lastElapsed && silenced >= lastSilenced)
        if (stoppedAt != null) assertTrue("$at: silenced after the stop", !clock.silenced)
        lastElapsed = elapsed
        lastSilenced = silenced
      }
    }
  }

  @Test fun onlyTheNotificationsStopEndsTheRecordingAndTheServiceAlwaysEnds() {
    val actions = listOf(null, "", MeetingCommands.ACTION_STOP, "android.intent.action.MAIN", MeetingCommands.ACTION_STOP.lowercase(), MeetingCommands.ACTION_STOP + " ")
    for (seed in 1..500) {
      val r = Random(seed)
      var recording = true
      var serviceUp = true
      repeat(20) {
        val action = actions.random(r)
        var stops = 0
        var ends = 0
        val failing = r.nextInt(4) == 0
        val keep = runCatching {
          MeetingCommands.handle(MeetingCommands.of(action), { stops++; recording = false; if (failing) error("the recorder failed") }, { ends++; serviceUp = false })
        }
        if (action == MeetingCommands.ACTION_STOP) {
          assertEquals("seed $seed", 1, stops)
          assertEquals("seed $seed: a stop that failed still ends the service", 1, ends)
          assertTrue("seed $seed", !recording && !serviceUp)
          assertTrue("seed $seed", keep.isFailure == failing && (keep.getOrNull() ?: false) == false)
          recording = true
          serviceUp = true
        } else {
          assertEquals("seed $seed: '$action' must keep recording", Result.success(true), keep)
          assertTrue("seed $seed", stops == 0 && ends == 0 && recording && serviceUp)
        }
      }
    }
  }
}
