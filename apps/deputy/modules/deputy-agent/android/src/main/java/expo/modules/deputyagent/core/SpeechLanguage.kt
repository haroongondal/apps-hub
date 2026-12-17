package expo.modules.deputyagent.core

/** The languages the mic can listen in. `tag` goes to RecognizerIntent as EXTRA_LANGUAGE and EXTRA_LANGUAGE_PREFERENCE. */
enum class SpeechLanguage(val id: String, val tag: String, val english: String) {
  ENGLISH("en", "en-US", "English"),
  URDU("ur", "ur-PK", "Urdu"),
  ARABIC("ar", "ar", "Arabic");

  companion object {
    val DEFAULT = ENGLISH

    /** An unknown or missing id means English, which is what the mic did before there was a choice. */
    fun fromId(id: String?): SpeechLanguage = entries.firstOrNull { it.id == id } ?: DEFAULT
  }
}

/** What the speech dialog gave back. Result codes are RecognizerIntent's: RESULT_NO_MATCH is RESULT_FIRST_USER (1), then client, server, network and audio errors (2 to 5). */
sealed class SpeechOutcome {
  data class Heard(val text: String) : SpeechOutcome()
  /** The owner closed the dialog, or nothing was understood. The task box stays as it was. */
  object Nothing : SpeechOutcome()
  data class Failed(val message: String) : SpeechOutcome()
}

object SpeechResult {
  const val RESULT_OK = -1
  const val RESULT_CANCELED = 0
  const val NO_MATCH = 1
  const val CLIENT_ERROR = 2
  const val SERVER_ERROR = 3
  const val NETWORK_ERROR = 4
  const val AUDIO_ERROR = 5

  fun cantListen(language: SpeechLanguage) =
    "This phone can't listen in ${language.english} yet. Try English or type the task."

  fun map(resultCode: Int, heard: String?, language: SpeechLanguage): SpeechOutcome {
    if (resultCode == RESULT_OK) return heard?.trim()?.takeIf { it.isNotEmpty() }?.let { SpeechOutcome.Heard(it) } ?: SpeechOutcome.Nothing
    return when (resultCode) {
      RESULT_CANCELED, NO_MATCH -> SpeechOutcome.Nothing
      // A recognizer that lacks the language usually ends the dialog with a client or server error and no text.
      CLIENT_ERROR, SERVER_ERROR ->
        SpeechOutcome.Failed(if (language == SpeechLanguage.DEFAULT) "The speech recognizer failed. Try again or type the task." else cantListen(language))
      NETWORK_ERROR -> SpeechOutcome.Failed("The speech recognizer needs a network connection. Try again or type the task.")
      AUDIO_ERROR -> SpeechOutcome.Failed("The microphone did not work. Try again or type the task.")
      else -> SpeechOutcome.Nothing
    }
  }
}
