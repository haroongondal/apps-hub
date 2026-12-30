package expo.modules.aihubcore.core

import java.io.File
import java.net.SocketTimeoutException
import java.util.concurrent.CancellationException
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** One request from the first send to what the app hears and what the hub writes down, with the real Provider against a fake service. */
class OutcomeTest {
  private val key = "gsk_aaaa1111bbbb"
  private val prompt = "PROMPT about something private"
  private val ok = HttpReply(200, """{"choices":[{"message":{"role":"assistant","content":"REPLY"}}],"usage":{"prompt_tokens":3,"completion_tokens":1}}""")

  private var settled = false
  private val written = mutableListOf<Outcome>()
  private val told = mutableListOf<Outcome>()
  private val keyEvents = mutableListOf<KeyEvent>()

  private fun cancel() {
    settled = true
  }

  private fun run(sleep: (Long) -> Unit = {}, transport: () -> HttpReply) {
    val provider = Provider(KeyRing(listOf(key)), { _, _, _, _ -> transport() }, sleep, onKey = { _, e -> keyEvents += e }, stop = { settled })
    val work = {
      val turn = provider.chat(Job.CHAT.default, listOf(Msgs.user(prompt)), maxTokens = 10)
      Served(Results.chat(turn), turn.served.service, JobCount(1, turn.usage.inputTokens, turn.usage.outputTokens))
    }
    finishRequest("picture", work, claim = { !settled.also { settled = true } }, write = { written += it }, answer = { told += it })
  }

  private fun nothingIsWrittenOrSaid(why: String) {
    assertEquals(why, 0, written.size)
    assertEquals(why, 0, told.size)
    assertTrue(why, keyEvents.isEmpty())
  }

  // The app cancels and lets go; the hub closes and interrupts the thread, and the wait for the answer ends as if it had run out of time.
  @Test fun aCancelledRequestWhoseWaitIsInterruptedIsNoTimeout() {
    run { cancel(); throw SocketTimeoutException("interrupted") }
    nothingIsWrittenOrSaid("cancelled while the answer was awaited")
  }

  @Test fun aCancelledRequestWhoseRateLimitWaitIsInterruptedIsNoErrorOfTheHub() {
    run(sleep = { cancel(); throw InterruptedException() }) { HttpReply(429, "", retryAfterMs = 30_000) }
    assertEquals(0, written.size)
    assertEquals(0, told.size)
    assertEquals("only the limit it met before it was cancelled", listOf(KeyEvent(KeyStatus.LIMITED, 429, 30_000)), keyEvents)
  }

  @Test fun anAnswerThatComesAfterTheCancelCountsNowhere() {
    run { cancel(); ok }
    nothingIsWrittenOrSaid("cancelled just before the answer came")
  }

  @Test fun aKeyRefusedOrLimitedAfterTheCancelSaysNothingAboutTheKey() {
    for (code in listOf(401, 429)) {
      settled = false
      run { cancel(); HttpReply(code, "") }
      nothingIsWrittenOrSaid("HTTP $code after the cancel")
    }
  }

  @Test fun aRequestTheAppStillWaitsForIsWrittenOnceAndAnswered() {
    run { ok }
    assertEquals(JobCount(1, 3, 1), written.single().served!!.count)
    assertEquals(written, told)
    assertEquals(listOf(KeyEvent(KeyStatus.OK)), keyEvents)
    assertEquals(LoggedCall("com.app", "chat", "groq", 9), written.single().row("com.app", Job.CHAT, Service.GROQ, 9))
  }

  @Test fun aRealTimeoutAndARealHubErrorAreStillWrittenAndAnswered() {
    run { throw SocketTimeoutException("read timed out") }
    settled = false
    run { error("a bug") }
    assertEquals(listOf("timeout", "internal"), written.map { it.error })
    assertTrue(written.all { it.logged })
    assertEquals(written, told)
  }

  @Test fun aFailureRowHoldsTheKindTheStatusTheFallbackAndTheReplyShapeAndNothingElse() {
    val e = AiError(AiError.Kind.SERVER, "the service's words", service = Service.GEMINI, httpCode = 200, fellBack = true, detail = "fields data, data 1 of 8 texts")
    finishRequest("picture", { throw e }, { true }, { written += it }, { told += it })
    val row = written.single().row("com.app", Job.EMBED, Service.GEMINI, 9)
    assertEquals(LoggedCall("com.app", "embed", "gemini", 9, "server", 200, true, "fields data, data 1 of 8 texts"), row)
    val bug = Outcome(error = "internal").row("com.app", Job.CHAT, Service.GROQ, 9)
    assertEquals(LoggedCall("com.app", "chat", "groq", 9, "internal", null, false, null), bug)
  }

  // A mistake in the request, a cancel and a file too big for the phone's memory are told to the app and are no failed call to log.
  @Test fun whatIsNoFailedCallIsAnsweredButNotLogged() {
    for ((thrown, kind) in listOf(BadRequest("r", "Too big.") to "invalid", CancellationException() to "cancelled", OutOfMemoryError() to "too_large")) {
      settled = false
      finishRequest("picture", { throw thrown }, { !settled.also { settled = true } }, { written += it }, { told += it })
      assertEquals(kind, told.last().error)
      assertFalse(kind, written.last().logged)
    }
  }

  @Test fun aLogRowNeverHoldsTheRequestTheReplyTheErrorTextOrAKey() {
    run { HttpReply(400, """{"error":"bad request: $prompt with $key"}""") }
    settled = false
    run { HttpReply(200, """{"unexpected":"$prompt"}""") }
    assertTrue("the app does hear the service's words", told.first().message.contains(prompt))
    val log = CallLog.toJson(written.map { it.row("com.app", Job.CHAT, Service.GROQ, 9) })
    assertTrue(log, log.contains("\"bad_request\"") && log.contains("\"code\":400"))
    for (secret in listOf(prompt, "PROMPT", key, "bad request:", "rejected")) assertFalse("$secret in $log", log.contains(secret))
  }

  /** Worker needs Android, so this pins how it hands over to the code tested above. */
  @Test fun theWorkerWritesOnlyThroughAnOutcomeAndSettlesBeforeItInterrupts() {
    val worker = File("src/main/java/expo/modules/aihubcore/android/Worker.kt").readText()
    assertEquals(1, Regex("""finishRequest\(""").findAll(worker).count())
    assertFalse("rows come from Outcome.row", worker.contains("LoggedCall("))
    assertEquals("one place writes the log", 1, Regex("""store\.update\("call_log"\)""").findAll(worker).count())
    val shutdown = worker.substringAfter("fun shutdown()").substringBefore("private fun pump()")
    assertTrue("an interrupted thread must find its request answered", shutdown.indexOf("settle(p)") in 0 until shutdown.indexOf("executor.shutdownNow()"))
    val cancel = worker.substringAfter("private fun cancel(p: Pending)").substringBefore("fun status()")
    assertTrue("a cancelled call must find its request answered, or it is sent again", cancel.indexOf("settle(p)") in 0 until cancel.indexOf("p.transport.cancel()"))
    // The error text goes back to the calling app only, never into the log.
    assertFalse(worker.substringAfter("private fun write(").substringBefore("fun notePending(").contains("message"))
    for (line in worker.lines().filter { it.contains(Regex("""\.message\b""")) }) {
      assertTrue(line, line.contains("it.onError("))
    }
  }
}
