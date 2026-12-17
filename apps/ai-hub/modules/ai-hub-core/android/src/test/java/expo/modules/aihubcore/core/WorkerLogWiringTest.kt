package expo.modules.aihubcore.core

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Worker (needs Android) writes the call log. These pin what a row is built from: who, which job and service, when, and for a failure the
 * error kind, HTTP status, whether it fell back and AiError.detail (field names and counts). Never the request, the reply, the error text
 * or a key.
 */
class WorkerLogWiringTest {
  private val worker = File("src/main/java/expo/modules/aihubcore/android/Worker.kt").readText()

  @Test fun aCallLogRowHoldsOnlyWhoWhatWhenAndTheFailureKind() {
    assertEquals("two places build a row", 2, Regex("""LoggedCall\(""").findAll(worker).count())
    assertTrue(worker.contains("LoggedCall(pkg, job.name.lowercase(), Settings.key(service), now)"))
    assertTrue(
      worker.contains("LoggedCall(p.pkg, job.name.lowercase(), Settings.key(used), System.currentTimeMillis(), error, httpCode, fellBack, detail)"),
    )
    assertTrue(worker.contains("recordFailure(p, e.kind.name.lowercase(), e.service, e.httpCode, e.fellBack, e.detail)"))
    assertTrue(worker.contains("recordFailure(p, \"internal\", null, null, false, null)"))
    assertEquals("recordFailure is called only from these two places", 2, Regex("""recordFailure\(p,""").findAll(worker).count())
    // The error text goes back to the calling app only, never into the log.
    for (line in worker.lines().filter { it.contains("e.message") }) {
      assertTrue(line, line.trim().startsWith("settle(p) {") || line.trim().startsWith("return send(callback, e.requestId) {"))
    }
    assertTrue(worker.substringAfter("private fun recordFailure(").substringBefore("fun notePending").contains("message").not())
  }
}
