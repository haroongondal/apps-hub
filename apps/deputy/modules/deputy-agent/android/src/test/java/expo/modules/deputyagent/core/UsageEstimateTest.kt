package expo.modules.deputyagent.core

import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** Wave 14: a reply that leaves its token counts out is priced from its size, so the cost limits still hold. */
class UsageEstimateTest {
  private val message = """{"role":"assistant","content":"hi"}"""

  @Test fun fourCharactersMakeATokenRoundedUp() {
    assertEquals(0L, Usage.estimate(0))
    assertEquals(1L, Usage.estimate(1))
    assertEquals(1L, Usage.estimate(4))
    assertEquals(2L, Usage.estimate(5))
  }

  @Test fun aReplyWithNoUsageIsPricedFromTheRequestAndTheReply() {
    val request = "x".repeat(4_001)
    val turn = ProviderJson.parse("""{"choices":[{"message":$message}]}""", request)
    assertEquals(Usage(1_001, 0, Usage.estimate(message.length)), turn.usage)
  }

  @Test fun onlyTheCountThatIsMissingIsEstimated() {
    val request = "x".repeat(400)
    assertEquals(Usage(100, 0, 7), ProviderJson.parse("""{"choices":[{"message":$message}],"usage":{"completion_tokens":7}}""", request).usage)
    assertEquals(Usage(50, 0, Usage.estimate(message.length)), ProviderJson.parse("""{"choices":[{"message":$message}],"usage":{"prompt_tokens":50}}""", request).usage)
  }

  @Test fun theOwnKeyProviderEstimatesFromTheBodyItSent() = runTest {
    var sent = ""
    val provider = OpenAiCompatProvider("https://x.test/v1/", "m", listOf("k"), null) { _, _, body ->
      sent = body
      HttpReply(200, """{"choices":[{"message":$message}]}""")
    }
    val usage = provider.step(listOf(Msgs.user("y".repeat(10_000))), emptyList()).usage
    assertEquals(Usage.estimate(sent.length), usage.inputTokens)
    assertTrue(usage.inputTokens > 2_500)
  }

  @Test fun aRunWhoseProviderNeverReportsUsageStillStopsAtTheCostLimit() {
    val guard = Guard(Caps(maxCostUsd = 0.01), Prices(1.0, 0.1, 2.0), { 0L }, 0.0)
    val request = "x".repeat(40_000) // about 10,000 tokens a step: $0.01 at $1 per million
    guard.addUsage(ProviderJson.parse("""{"choices":[{"message":$message}]}""", request).usage)
    assertEquals(Cap.COST, guard.tripped())
  }

  @Test fun aHubReplyWithNoUsageIsEstimatedToo() = runTest {
    val raw = """{"role":"assistant","content":"ok"}"""
    var request = ""
    val hub = HubCall { r, _ -> request = r; """{"text":"ok","toolCalls":[],"model":"m","service":"gemini","raw":$raw}""" }
    val own = object : LlmProvider {
      override suspend fun step(history: List<Msg>, tools: List<ToolSpec>) =
        ModelTurn(Msg("assistant", buildJsonObject { put("role", "assistant") }), emptyList(), Usage(0, 0, 0), null)
    }
    val usage = HubFirst(hub, own, HubPause { 0L }, {}) { "id" }.step(listOf(Msgs.user("z".repeat(8_000))), emptyList()).usage
    assertEquals(Usage(Usage.estimate(request.length), 0, Usage.estimate(raw.length)), usage)
  }
}
