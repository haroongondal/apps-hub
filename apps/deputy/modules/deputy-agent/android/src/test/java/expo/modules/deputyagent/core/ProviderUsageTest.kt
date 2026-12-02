package expo.modules.deputyagent.core

import org.junit.Assert.assertEquals
import org.junit.Test

/** Wave 14: the token counts the cost limits are priced from. */
class ProviderUsageTest {
  private fun usage(json: String) =
    ProviderJson.parse("""{"choices":[{"message":{"role":"assistant","content":"hi"}}],"usage":$json}""").usage

  // Gemini's OpenAI-compatible endpoint can leave thinking tokens out of completion_tokens while total_tokens counts them;
  // they are billed as output, so the cost limits must count them too.
  @Test fun thinkingTokensOnlyInTheTotalStillCountAsOutput() =
    assertEquals(Usage(1_200, 0, 2_080), usage("""{"prompt_tokens":1200,"completion_tokens":80,"total_tokens":3280}"""))

  @Test fun aTotalThatMatchesThePartsChangesNothing() =
    assertEquals(Usage(1_200, 1_000, 80), usage("""{"prompt_tokens":1200,"completion_tokens":80,"total_tokens":1280,"prompt_tokens_details":{"cached_tokens":1000}}"""))

  @Test fun aTotalBelowThePartsNeverLowersTheOutput() =
    assertEquals(Usage(1_200, 0, 80), usage("""{"prompt_tokens":1200,"completion_tokens":80,"total_tokens":100}"""))

  @Test fun negativeCountsFromABrokenReplyCountAsNothingSoTheyCannotLowerTheSpend() {
    assertEquals(Usage(0, 0, 0), usage("""{"prompt_tokens":-5000000,"completion_tokens":-1}"""))
    val g = Guard(Caps(), Prices(1.0, 0.1, 2.0), { 0L }, 0.0)
    g.addUsage(Usage(1_000_000, 0, 0))
    g.addUsage(usage("""{"prompt_tokens":-5000000,"completion_tokens":-1}"""))
    assertEquals(1.0, g.costUsd, 1e-9)
  }
}
