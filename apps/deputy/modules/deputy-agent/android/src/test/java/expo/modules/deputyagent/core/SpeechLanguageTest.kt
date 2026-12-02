package expo.modules.deputyagent.core

import org.junit.Assert.assertEquals
import org.junit.Test

class SpeechLanguageTest {
  @Test fun tagsMatchTheRecognizerLanguages() {
    assertEquals("en-US", SpeechLanguage.ENGLISH.tag)
    assertEquals("ur-PK", SpeechLanguage.URDU.tag)
    assertEquals("ar", SpeechLanguage.ARABIC.tag)
  }

  @Test fun unknownOrMissingIdIsEnglish() {
    assertEquals(SpeechLanguage.ENGLISH, SpeechLanguage.fromId(null))
    assertEquals(SpeechLanguage.ENGLISH, SpeechLanguage.fromId("fr"))
    assertEquals(SpeechLanguage.URDU, SpeechLanguage.fromId("ur"))
    assertEquals(SpeechLanguage.ARABIC, SpeechLanguage.fromId("ar"))
  }

  @Test fun heardTextIsTrimmedAndEmptyIsNothing() {
    assertEquals(SpeechOutcome.Heard("open clock"), SpeechResult.map(SpeechResult.RESULT_OK, " open clock ", SpeechLanguage.URDU))
    assertEquals(SpeechOutcome.Nothing, SpeechResult.map(SpeechResult.RESULT_OK, "  ", SpeechLanguage.URDU))
    assertEquals(SpeechOutcome.Nothing, SpeechResult.map(SpeechResult.RESULT_OK, null, SpeechLanguage.ENGLISH))
  }

  @Test fun closingTheDialogOrNoMatchChangesNothing() {
    assertEquals(SpeechOutcome.Nothing, SpeechResult.map(SpeechResult.RESULT_CANCELED, null, SpeechLanguage.URDU))
    assertEquals(SpeechOutcome.Nothing, SpeechResult.map(SpeechResult.NO_MATCH, null, SpeechLanguage.ARABIC))
  }

  @Test fun recognizerErrorInAnotherLanguageSaysThePhoneCantListenThere() {
    val urdu = SpeechResult.map(SpeechResult.CLIENT_ERROR, null, SpeechLanguage.URDU)
    assertEquals(SpeechOutcome.Failed("This phone can't listen in Urdu yet. Try English or type the task."), urdu)
    val arabic = SpeechResult.map(SpeechResult.SERVER_ERROR, null, SpeechLanguage.ARABIC)
    assertEquals(SpeechOutcome.Failed("This phone can't listen in Arabic yet. Try English or type the task."), arabic)
  }

  @Test fun recognizerErrorInEnglishIsNotBlamedOnTheLanguage() {
    val e = SpeechResult.map(SpeechResult.CLIENT_ERROR, null, SpeechLanguage.ENGLISH) as SpeechOutcome.Failed
    assertEquals(false, e.message.contains("can't listen in"))
  }

  @Test fun networkAndAudioErrorsHavePlainMessages() {
    assertEquals(true, (SpeechResult.map(SpeechResult.NETWORK_ERROR, null, SpeechLanguage.URDU) as SpeechOutcome.Failed).message.contains("network"))
    assertEquals(true, (SpeechResult.map(SpeechResult.AUDIO_ERROR, null, SpeechLanguage.URDU) as SpeechOutcome.Failed).message.contains("microphone"))
  }
}
