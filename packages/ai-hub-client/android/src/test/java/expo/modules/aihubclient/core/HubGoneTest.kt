package expo.modules.aihubclient.core

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class HubGoneTest {
  @Test fun aHubThatDiesWithTheRequestInHandIsADropAndOneThatDiedBeforeIsMissing() {
    val before = HubGone.error(handedOver = false)
    assertEquals(Kinds.HUB_MISSING, before.kind)
    assertEquals("AI hub stopped. Try again, or use this app's own key.", before.message)
    val after = HubGone.error(handedOver = true)
    assertEquals(Kinds.DROPPED, after.kind)
    assertEquals("AI hub stopped before the answer came. Try again.", after.message)
  }

  // The binding needs a phone; this pins that each way Android reports a dead hub ends the wait at once.
  @Test fun everyWayAndroidReportsADeadHubEndsTheWait() {
    val client = File("src/main/java/expo/modules/aihubclient/AiHubClient.kt").readText()
    for (f in listOf("onServiceDisconnected", "onBindingDied", "onNullBinding")) assertTrue(f, client.contains("override fun $f(name: ComponentName?) = gone()"))
    val gone = client.substringAfter("private fun gone(").substringBefore("\n    }")
    assertTrue(gone.contains("HubGone.error(handedOver)"))
    assertTrue(gone.contains("hub.completeExceptionally(e)") && gone.contains("reply.completeExceptionally(e)"))
    assertTrue("marked before the request leaves", client.contains(Regex("link\\.handedOver = true\\s+call\\(link\\) \\{ hub\\.submit\\(")))
  }
}
