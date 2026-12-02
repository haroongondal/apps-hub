package expo.modules.deputyagent.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class StartedWriteBackTest {
  private val started = true
  private val writes = mutableListOf<Pair<Long, String>>()
  private fun after(r: Boolean, ref: Long?, trusted: Boolean, caller: String? = "com.haroon.inflow") = StartedWriteBack.afterStart(r, caller, ref, { trusted }) { id, s -> writes += id to s }

  @Test fun startWritesStartedForTheReference() {
    assertTrue(after(started, 42L, true))
    assertEquals(listOf(42L to "started"), writes)
  }

  @Test fun aStartThatFailedWritesNothing() {
    assertFalse(after(false, 42L, true))
    assertTrue(writes.isEmpty())
  }

  @Test fun noReferenceMeansNoWrite() {
    assertFalse(after(started, null, true))
    assertTrue(writes.isEmpty())
  }

  @Test fun anUntrustedOrMissingInflowIsNeverWrittenTo() {
    var wrote = false
    assertFalse(StartedWriteBack.afterStart(started, "com.haroon.inflow", 7L, { false }) { _, _ -> wrote = true })
    assertFalse(wrote)
  }

  @Test fun trustIsAskedBeforeTheWriteAndAFailedWriteIsNotAnError() {
    val order = mutableListOf<String>()
    assertFalse(StartedWriteBack.afterStart(started, "com.haroon.inflow", 7L, { order += "trust"; true }) { _, _ -> order += "write"; error("refused") })
    assertEquals(listOf("trust", "write"), order)
  }

  @Test fun onlyInflowsOwnRefMovesAnInflowSuggestion() {
    for (other in listOf("app.netlens", "com.haroon.pdfeditor", "com.haroon.designeditor", null, "com.evil.inflow")) {
      assertFalse(other.toString(), after(started, 42L, true, other))
    }
    assertTrue(writes.isEmpty())
    assertTrue(after(started, 42L, true, "com.haroon.inflow"))
    assertEquals(listOf(42L to "started"), writes)
  }
}
