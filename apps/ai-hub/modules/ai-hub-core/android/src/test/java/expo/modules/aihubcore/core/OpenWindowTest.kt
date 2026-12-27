package expo.modules.aihubcore.core

import java.io.File
import java.util.concurrent.atomic.AtomicInteger
import kotlin.concurrent.thread
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class OpenWindowTest {
  private var jobs = 0
  private var allowed = true
  private val seen = mutableListOf<String>()
  private val window = OpenWindow({ jobs > 0 }, { seen += if (allowed) "enter" else "refused"; allowed }, { seen += "leave" })

  private fun jobsNow(n: Int) {
    jobs = n
    window.update()
  }

  @Test fun theHubIsInTheForegroundFromTheFirstOpenRequestToTheLast() {
    for (n in listOf(1, 2, 1, 0)) jobsNow(n)
    assertEquals(listOf("enter", "leave"), seen)
    jobsNow(1)
    assertEquals(listOf("enter", "leave", "enter"), seen)
  }

  @Test fun aRefusalIsNoFailureAndTheNextRequestAsksAgain() {
    allowed = false
    jobsNow(1)
    allowed = true // a second app asks, and this one is in front
    jobsNow(2)
    jobsNow(0)
    assertEquals(listOf("refused", "enter", "leave"), seen)
  }

  @Test fun aRequestThatWasNeverInTheForegroundHasNothingToLeave() {
    allowed = false
    jobsNow(1)
    jobsNow(0)
    assertEquals(listOf("refused"), seen)
  }

  // A late "leave" after a newer "enter" would leave an open request without the foreground.
  @Test fun requestsOpeningAndClosingAtTheSameTimeEndInTheRightState() {
    repeat(200) {
      val open = AtomicInteger()
      var front = false
      val w = OpenWindow({ open.get() > 0 }, { front = true; true }, { front = false })
      val threads = (1..4).map { thread { repeat(20) { open.incrementAndGet(); w.update(); open.decrementAndGet(); w.update() } } }
      threads.forEach { it.join() }
      assertFalse(front)
      open.incrementAndGet()
      w.update()
      assertTrue(front)
    }
  }
}

/** The Android half (AiHubService, Worker, the manifest) needs a phone to run; these pin how it is wired. */
class ForegroundWiringTest {
  private fun source(path: String) = File("src/main/$path").readText()
  private val service = source("java/expo/modules/aihubcore/android/AiHubService.kt")
  private val worker = source("java/expo/modules/aihubcore/android/Worker.kt")

  @Test fun theManifestNamesTheOneTrueTypeAndItsTwoPermissionsAndAsksForNoOther() {
    val m = source("AndroidManifest.xml")
    val hub = m.substringAfter("<service").substringBefore("</service>")
    assertTrue(hub.contains("""android:foregroundServiceType="dataSync""""))
    assertEquals(
      setOf("com.haroon.permission.AUTOPILOT", "android.permission.FOREGROUND_SERVICE", "android.permission.FOREGROUND_SERVICE_DATA_SYNC"),
      Regex("""<uses-permission android:name="([^"]+)"""").findAll(m).map { it.groupValues[1] }.toSet(),
    )
  }

  @Test fun aRefusalByAndroidIsCaughtSoTheRequestStillRuns() {
    val enter = service.substringAfter("private fun enterForeground()").substringBefore("private fun leaveForeground()")
    assertTrue(enter.contains("ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC"))
    assertTrue(enter.contains("catch (e: RuntimeException) {\n    false"))
    val timeout = service.substringAfter("override fun onTimeout(startId: Int, fgsType: Int) {").substringBefore("\n  }")
    assertTrue(timeout.contains("leaveForeground()") && timeout.contains("stopSelf()"))
  }

  @Test fun theNoticeIsFixedTextThatNamesNoAppAndNothingThatWasAsked() {
    val texts = Regex("""setContent(?:Title|Text)\(([^)]*)\)""").findAll(service).map { it.groupValues[1] }.toList()
    assertEquals(listOf("\"AI hub is working\"", "\"Waiting for an AI answer.\""), texts)
    assertEquals("one notice, no other text on it", 0, Regex("setSubText|setTicker|setStyle|putExtra|addExtras").findAll(service).count())
  }

  @Test fun everyWayARequestOpensOrClosesUpdatesTheWindow() {
    for (part in listOf("fun submit(" to "fun cancel(", "fun cancel(" to "fun status(", "fun shutdown(" to "private fun pump(", "private fun run(" to "private fun execute(")) {
      assertTrue(part.first, worker.substringAfter(part.first).substringBefore(part.second).contains("window.update()"))
    }
    assertTrue("in the foreground before the request goes out", worker.substringAfter("fun submit(").substringBefore("fun cancel(").contains("window.update()\n    pump()"))
  }

  // Binder reports a full reply buffer as a dead app too; swallowing it left a live app waiting its whole five minutes.
  @Test fun aReplyThatCouldNotBeHandedOverIsAlwaysFollowedByAnError() {
    val send = worker.substringAfter("private fun send(").substringBefore("private fun close(")
    assertTrue(send.contains("catch (e: RemoteException) {"))
    assertFalse(send.contains("return"))
  }
}
