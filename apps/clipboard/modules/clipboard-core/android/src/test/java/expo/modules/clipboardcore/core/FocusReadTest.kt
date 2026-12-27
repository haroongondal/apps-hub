package expo.modules.clipboardcore.core

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

/** The window that reads the clipboard holds the phone's focus, and a second read waits until it is gone, so it must go in every case. */
class FocusReadTest {
  private val log = mutableListOf<String>()
  private fun reading(vararg answers: Boolean?): FocusRead {
    val left = answers.toMutableList()
    return FocusRead({ log += "read"; left.removeAt(0) }, { log += "close" }, { log += "then $it" })
  }

  @Test fun `it reads until there is an answer, then closes once and goes on`() {
    val focus = reading(null, false)
    focus.run(last = false)
    assertEquals("nothing to read yet, so the window stays", listOf("read"), log)
    focus.run(last = false)
    focus.run(last = true)
    assertEquals(listOf("read", "read", "close", "then false"), log)
  }

  @Test fun `the last try closes and goes on without an answer`() {
    reading(null).run(last = true)
    assertEquals(listOf("read", "close", "then null"), log)
  }

  @Test fun `a read that throws still closes`() {
    val focus = FocusRead({ error("disk full") }, { log += "close" }, { log += "then" })
    assertThrows(IllegalStateException::class.java) { focus.run(last = false) }
    focus.run(last = true)
    assertEquals(listOf("close"), log)
  }

  @Test fun `every read of the service goes through it, and closing frees the next read`() {
    val service = File("src/main/java/expo/modules/clipboardcore/android/CaptureService.kt").readText()
    assertEquals("one place adds the window", 1, Regex("""wm\.addView\(""").findAll(service).count())
    val window = service.substringAfter("private fun withFocus(", "").substringBefore("\n  }\n")
    assertTrue(window.contains("FocusRead(read, {\n      runCatching { wm.removeView(view) }\n      grabbing = false\n    })"))
  }
}
