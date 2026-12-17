package expo.modules.audiochunks.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class MeetingCommandTest {
  @Test
  fun onlyTheStopActionStops() {
    assertEquals(MeetingCommand.STOP, MeetingCommands.of("expo.modules.audiochunks.action.STOP_MEETING"))
    assertEquals(MeetingCommand.KEEP_RECORDING, MeetingCommands.of(null))
    assertEquals(MeetingCommand.KEEP_RECORDING, MeetingCommands.of("android.intent.action.VIEW"))
    assertEquals(MeetingCommand.KEEP_RECORDING, MeetingCommands.of("expo.modules.audiochunks.action.stop_meeting"))
  }

  @Test
  fun stopEndsTheRecordingThenTheService() {
    val calls = mutableListOf<String>()
    val keep = MeetingCommands.handle(MeetingCommand.STOP, { calls += "recording" }, { calls += "service" })
    assertFalse(keep)
    assertEquals(listOf("recording", "service"), calls)
  }

  @Test
  fun theServiceStopsEvenWhenTheRecorderFails() {
    val calls = mutableListOf<String>()
    try {
      MeetingCommands.handle(MeetingCommand.STOP, { throw IllegalStateException("stop failed") }, { calls += "service" })
    } catch (e: IllegalStateException) {
      calls += "thrown"
    }
    assertEquals(listOf("service", "thrown"), calls)
  }

  @Test
  fun aStartKeepsRecordingAndTouchesNothing() {
    val calls = mutableListOf<String>()
    assertTrue(MeetingCommands.handle(MeetingCommand.KEEP_RECORDING, { calls += "recording" }, { calls += "service" }))
    assertTrue(calls.isEmpty())
  }
}
