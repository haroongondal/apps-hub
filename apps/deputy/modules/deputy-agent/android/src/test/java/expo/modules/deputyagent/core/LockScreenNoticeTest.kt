package expo.modules.deputyagent.core

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

// The running notification said "Step 2: <action>" and the gate, finished and skipped ones held task text, all as
// VISIBILITY_PRIVATE, which a default lock screen ("Show sensitive content" on) shows in full.
class LockScreenNoticeTest {
  @Test fun onlyTheRunningNoticeShowsOnTheLockScreenAndTheRestAreSecret() {
    assertEquals(LockScreenNotice.PRIVATE, LockScreenNotice.visibility(DeputyNotice.RUN))
    for (n in listOf(DeputyNotice.GATE, DeputyNotice.FINISHED, DeputyNotice.SKIPPED)) assertEquals(n.name, LockScreenNotice.SECRET, LockScreenNotice.visibility(n))
    assertEquals(-1, LockScreenNotice.SECRET)
    assertEquals(0, LockScreenNotice.PRIVATE)
  }

  // The glue needs a device, so its source text is pinned: the running notification has a fixed title and no step text.
  @Test fun theRunningNotificationCarriesNoStepTextAndEachNoticeUsesTheDecision() {
    val t = File("src/main/java/expo/modules/deputyagent/android/Notifier.kt").readLines().filterNot { it.trimStart().startsWith("//") }.joinToString("\n")
    val run = t.substringAfter("fun run(").substringBefore(".build()")
    assertTrue(run, run.startsWith("c: Context)") && run.contains(".setContentTitle(LockScreenNotice.RUN_TITLE)") && !run.contains("setContentText"))
    assertFalse("no step text reaches the running notification", t.contains("fun progress("))
    for (n in DeputyNotice.values()) assertTrue(n.name, t.contains("setVisibility(LockScreenNotice.visibility(DeputyNotice.${n.name}))"))
    val agent = File("src/main/java/expo/modules/deputyagent/android/AgentRuntime.kt").readText()
    assertFalse(agent.contains("Notifier.progress"))
  }
}
