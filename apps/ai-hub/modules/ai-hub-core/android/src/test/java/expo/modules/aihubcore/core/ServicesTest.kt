package expo.modules.aihubcore.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class ServicesTest {
  @Test fun theKeyPrefixNamesTheService() {
    assertEquals(Service.GROQ, serviceOf("gsk_aaaa1111"))
    assertEquals(Service.GEMINI, serviceOf("AIzabbbb2222"))
    assertEquals(Service.GEMINI, serviceOf("AQ.Ab8RN6bbbb2222"))
    assertNull(serviceOf("sk-ant-nope"))
  }

  // A key rides in the Authorization header, which takes visible ASCII only: OkHttp throws on anything else before any key is tried.
  @Test fun aKeyWithAnInvisibleOrNonAsciiCharacterNamesNoService() {
    for (bad in listOf("gsk_aaaa\u200b1111", "AIzabbbb2222\uFEFF", "gsk_aaaa\n1111", "AQ.Ab8\tRN6", "gsk_aaaa 1111", "AIza\u06F1\u06F2\u06F3", "gsk_\uD83D\uDD11")) {
      assertNull(bad, serviceOf(bad))
    }
    val ring = KeyRing(listOf("gsk_bad\u200bkey", "gsk_good1111", "AIza\u00ADsoft"))
    assertEquals(listOf("gsk_good1111"), ring.keys(Service.GROQ))
    assertEquals(emptyList<String>(), ring.keys(Service.GEMINI))
  }

  @Test fun aLabelShowsTheServiceAndOnlyTheLastFourCharacters() {
    assertEquals("Groq key ending 1a2b", labelOf("gsk_secretsecret1a2b"))
    assertEquals("Gemini key ending 9z8y", labelOf("AIzaSyD-secret9z8y"))
    for (key in listOf("gsk_0123456789abcdef", "AIza0123456789", "AQ.Ab8RN6-0123_9z", "other-key-1234")) {
      assertEquals(4, labelOf(key).substringAfter("key ending ").length)
    }
  }

  @Test fun eachServiceHasItsOpenAiCompatibleBase() {
    assertEquals("https://api.groq.com/openai/v1/", Service.GROQ.baseUrl)
    assertEquals("https://generativelanguage.googleapis.com/v1beta/openai/", Service.GEMINI.baseUrl)
  }

  @Test fun jobDefaults() {
    assertEquals(ModelChoice(Service.GROQ, "openai/gpt-oss-120b"), Job.CHAT.default)
    assertEquals(ModelChoice(Service.GEMINI, "gemini-3.5-flash-lite"), Job.VISION.default)
    assertEquals(ModelChoice(Service.GEMINI, "gemini-embedding-001"), Job.EMBED.default)
    assertEquals(ModelChoice(Service.GROQ, "whisper-large-v3-turbo"), Job.TRANSCRIBE.default)
  }

  @Test fun onlyChatFallsBackToTheOtherService() {
    assertEquals(ModelChoice(Service.GEMINI, "gemini-3.5-flash-lite"), fallbackFor(Job.CHAT, Service.GROQ))
    assertEquals(ModelChoice(Service.GROQ, "openai/gpt-oss-120b"), fallbackFor(Job.CHAT, Service.GEMINI))
    for (job in listOf(Job.VISION, Job.EMBED, Job.TRANSCRIBE)) assertNull(fallbackFor(job, job.default.service))
  }
}
