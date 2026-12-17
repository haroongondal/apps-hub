package expo.modules.haloengine.core

import java.io.File
import java.nio.file.Files
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** Older builds wrote app names into probe.log; the first start of this build deletes that file once, and only once. */
class ProbeWipeTest {
  private fun dir(): File = Files.createTempDirectory("probe-wipe").toFile()

  @Test fun anOldLogIsDeletedOnceAndTheMarkerIsKept() {
    val d = dir()
    val log = File(d, Probe.LOG_FILE).apply { writeText("2026-11-30 notify flash pkg=com.example.chat colour=#FF0000\n") }
    assertTrue(Probe.wipeOldLogOnce(d))
    assertFalse(log.exists())
    assertTrue(File(d, Probe.WIPED_MARKER).exists())
  }

  @Test fun aLogWrittenAfterTheWipeIsNeverDeletedAgain() {
    val d = dir()
    Probe.wipeOldLogOnce(d)
    val log = File(d, Probe.LOG_FILE).apply { writeText("2026-12-02 notify flash colour=#FF0000\n") }
    assertFalse(Probe.wipeOldLogOnce(d))
    assertEquals("2026-12-02 notify flash colour=#FF0000\n", log.readText())
  }

  @Test fun aFreshInstallWithNoLogJustLeavesTheMarker() {
    val d = dir()
    assertTrue(Probe.wipeOldLogOnce(d))
    assertFalse(File(d, Probe.LOG_FILE).exists())
    assertTrue(File(d, Probe.WIPED_MARKER).exists())
  }

  @Test fun whenTheLogCannotBeDeletedTheMarkerIsNotWrittenSoTheNextStartTriesAgain() {
    val d = dir()
    File(d, Probe.LOG_FILE).apply { mkdirs(); File(this, "child").writeText("x") } // a non-empty directory: File.delete() fails
    assertFalse(Probe.wipeOldLogOnce(d))
    assertFalse(File(d, Probe.WIPED_MARKER).exists())
  }
}
