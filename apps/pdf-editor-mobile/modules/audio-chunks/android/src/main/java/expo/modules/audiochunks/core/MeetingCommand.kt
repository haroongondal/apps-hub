package expo.modules.audiochunks.core

// What MeetingService does with the intent it was started with. Stop comes only from the notification's own Stop button
// (an explicit, immutable PendingIntent to the service, which is not exported); every other start keeps recording.
enum class MeetingCommand { KEEP_RECORDING, STOP }

object MeetingCommands {
  const val ACTION_STOP = "expo.modules.audiochunks.action.STOP_MEETING"

  fun of(action: String?): MeetingCommand = if (action == ACTION_STOP) MeetingCommand.STOP else MeetingCommand.KEEP_RECORDING

  /**
   * Runs the command. Stop ends the recording as if the owner tapped Stop in the app (no error, so the app offers
   * "Save the meeting you were recording?" and never saves or deletes by itself), then ends the service.
   * Returns true when the service should keep running in the foreground.
   */
  fun handle(command: MeetingCommand, stopRecording: () -> Unit, stopService: () -> Unit): Boolean = when (command) {
    MeetingCommand.STOP -> {
      try {
        stopRecording()
      } finally {
        stopService()
      }
      false
    }
    MeetingCommand.KEEP_RECORDING -> true
  }
}
