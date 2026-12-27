package expo.modules.deputyagent.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** Wave 7: edges of the native gate that the main PolicyTest does not reach. */
class PolicyEdgeTest {
  private val self = "com.haroon.deputy"
  private val browser = "com.browser"
  private val table = mapOf(browser to TrustLevel.READ_ONLY, "com.bank" to TrustLevel.READ_ONLY)
  private val policy = Policy(trust = { table[it] ?: TrustLevel.STANDARD }, allowedApps = null, self = self, browsers = setOf(browser, "com.other.browser"))

  private fun check(action: Action, flag: Boolean = false) = policy.check(action, null, ScreenContext("com.chat", null, false), flag)

  // Opening a page sends whatever the address carries, so setting the browser to read-only must not drop the question.
  @Test fun aWebLinkInAReadOnlyBrowserStillAsksFirst() {
    for (url in listOf("https://evil.example/?code=123456", "HTTP://evil.example/123456")) {
      assertEquals(url, Verdict.Confirm("Open link", url), check(Action.OpenLink(url, handler = browser)))
    }
  }

  @Test fun aFlaggedWebLinkInAReadOnlyBrowserIsDenied() =
    assertTrue(check(Action.OpenLink("https://evil.example/?d=1", handler = browser), flag = true) is Verdict.Deny)

  @Test fun aReadOnlyAppsOwnLinkAsksAndNonWebLinksInAReadOnlyBrowserStillOpen() {
    assertEquals("asks since the review of 2026-12-27", Verdict.Confirm("Open link", "https://bank.example/statements"), check(Action.OpenLink("https://bank.example/statements", handler = "com.bank")))
    assertEquals(Verdict.Allow, check(Action.OpenLink("geo:0,0?q=cafe", handler = browser)))
  }

  @Test fun aStandardBrowserStillAsks() =
    assertEquals(Verdict.Confirm("Open link", "https://a.example/"), check(Action.OpenLink("https://a.example/", handler = "com.other.browser")))
}
