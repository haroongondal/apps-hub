package expo.modules.designmedia

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

// Source scan of the "Make a video" preview: its SurfaceView and player cannot run on the JVM.
class PreviewSurfaceTest {
  private val view = File(requireNotNull(System.getProperty("module.src")), "expo/modules/designmedia/android/CompositionView.kt").readText()

  private fun inOrder(code: String, vararg steps: String) {
    val at = steps.map { code.indexOf(it) }
    assertTrue("missing: ${steps.filterIndexed { i, _ -> at[i] < 0 }}", at.all { it >= 0 })
    assertEquals(at.sorted(), at)
  }

  // Phone test of 2026-12-29: paused, another Shape showed the picture cut off at the old width until Play.
  @Test
  fun `a new size gives the player a new drawing surface before the next frame is drawn`() {
    inOrder(
      view.substringAfter("private fun placeSurface() {").substringBefore("\n  }"),
      "val resized = w != surface.width || h != surface.height",
      "if (resized) player.clearVideoSurfaceView(surface)",
      "surface.layout(",
      "if (resized) player.setVideoSurfaceView(surface)",
    )
    inOrder(view.substringAfter("fun setPlan(").substringBefore("\n  }"), "placeSurface()", "player.setComposition(")
  }

  @Test
  fun `another Shape keeps the position and never starts playback`() {
    val setPlan = view.substringAfter("fun setPlan(").substringBefore("\n  }")
    assertTrue(setPlan.contains("player.currentPosition.coerceIn(0, durationMs(plan))"))
    assertTrue(!setPlan.contains("play()") && !setPlan.contains("playWhenReady"))
  }
}
