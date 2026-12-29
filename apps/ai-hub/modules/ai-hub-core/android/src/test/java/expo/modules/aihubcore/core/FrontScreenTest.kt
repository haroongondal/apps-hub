package expo.modules.aihubcore.core

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** React Native 0.81's host as ReactHostImpl, ReactLifecycleStateManager and ReactContext behave together. */
private class FakeHost {
  val heard = mutableListOf<String>()
  var running = false
  var current: String? = null

  /** ReactContext's own idea of it, which modules and dialogs use: a resume while the host already runs doesn't change it. */
  var seen: String? = null

  fun resume(screen: String) {
    heard += "resume $screen"
    current = screen
    if (!running) seen = screen
    running = true
  }

  fun pause(screen: String) {
    heard += "pause $screen"
    if (current != null && current != screen) throw AssertionError("Pausing an activity that is not the current activity. Current: $current Paused: $screen")
    running = false
  }

  fun destroy(screen: String) {
    if (current != screen) return
    running = false
    current = null
    seen = null
  }
}

class FrontScreenTest {
  private val host = FakeHost()
  private val front = FrontScreen(host::pause, host::resume)

  // The crash of 2026-12-30: AI hub came to the front while the card still counted as resumed, then the card paused.
  @Test fun aCardThatPausesAfterTheHubResumedDoesNotReachTheHost() {
    front.resumed("card")
    front.resumed("hub")
    front.paused("card")
    assertEquals(listOf("resume card", "pause card", "resume hub"), host.heard)
  }

  // Both are resumed in split screen, so Android sends the hub no new onResume when the card goes.
  @Test fun theHubBesideACardIsCurrentAgainWhenTheCardGoes() {
    front.resumed("hub")
    front.resumed("card")
    front.paused("card")
    host.destroy("card")
    assertEquals(listOf("hub", "hub", true), listOf(host.current, host.seen, host.running))
  }

  @Test fun inEveryOrderTheHostRunsWithTheScreenThatCameToTheFrontLast() {
    val events = listOf("hub", "card", "assist card").flatMap { s -> listOf("resumed", "paused", "destroyed").map { s to it } }
    fun check(order: List<Pair<String, String>>) {
      val host = FakeHost()
      val front = FrontScreen(host::pause, host::resume)
      val resumed = mutableListOf<String>()
      for ((screen, event) in order) {
        resumed -= screen
        when (event) {
          "resumed" -> { resumed += screen; front.resumed(screen) }
          "paused" -> front.paused(screen)
          else -> { front.paused(screen); host.destroy(screen) }
        }
        assertEquals("$order", resumed.isNotEmpty(), host.running)
        if (resumed.isNotEmpty()) assertEquals("$order", listOf(resumed.last(), resumed.last()), listOf(host.current, host.seen))
      }
      if (order.size < 5) events.forEach { check(order + it) }
    }
    check(emptyList())
  }

  // One React screen without it brings the crash back for all of them.
  @Test fun everyReactScreenOfTheAppGoesThroughIt() {
    val screens = File("../../../android/app/src/main/java/com/haroon/aihub").listFiles()!!.filter { it.readText().contains(": ReactActivity()") }
    assertEquals(listOf("JarvisActivity.kt", "MainActivity.kt"), screens.map { it.name }.sorted())
    for (screen in screens) {
      assertTrue(screen.name, screen.readText().contains("HubDelegate(this"))
      assertTrue(screen.name, screen.readText().contains("if (isTop) HubDelegate.front.resumed(this)"))
    }
  }
}
