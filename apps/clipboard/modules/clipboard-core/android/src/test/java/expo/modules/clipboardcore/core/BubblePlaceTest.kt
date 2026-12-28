package expo.modules.clipboardcore.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class BubblePlaceTest {
  private val screenW = 1080
  private val screenH = 2400
  private val above = 900 // keyboard height
  private val size = 132

  @Test fun `a finger moving left and up grows the distances`() {
    assertEquals(160 to 272, BubblePlace.dragged(88, 200, -72f, -72f))
    assertEquals(16 to 128, BubblePlace.dragged(88, 200, 72f, 72f))
  }

  @Test fun `a sub-pixel finger rounds to whole pixels`() {
    assertEquals(88 to 200, BubblePlace.dragged(88, 200, 0.4f, 0.4f))
  }

  @Test fun `the bubble stays fully on screen`() {
    val (dx, dy) = BubblePlace.clamped(10_000, 10_000, screenW, above, screenH, size)
    assertEquals(screenW - size, dx)
    assertEquals(screenH - above - size, dy)
  }

  @Test fun `the bubble never sinks under the keyboard`() {
    assertEquals(0, BubblePlace.clamped(-10_000, -10_000, screenW, above, screenH, size).second)
  }

  @Test fun `a tiny screen keeps the clamp whole`() {
    val (dx, dy) = BubblePlace.clamped(500, 500, 100, above, 1000, size)
    assertEquals(0, dx)
    assertEquals(0, dy)
  }

  @Test fun `a parked spot survives a taller keyboard`() {
    // parked 200 px above a 900 px keyboard; an emoji panel makes the keyboard 1 200 px
    val (_, dy) = BubblePlace.clamped(500, 200, screenW, 1200, screenH, size)
    assertEquals(200, dy) // still measured from the keyboard top, so it stays above it
  }

  @Test fun `the bubble stays under the status bar`() {
    val (_, dy) = BubblePlace.clamped(500, 10_000, screenW, above, screenH, size, top = 96)
    assertEquals(screenH - above - size - 96, dy)
  }

  @Test fun `any direction past the slop drags`() {
    assertTrue(BubblePlace.isDrag(30f, 0f, 12))
    assertTrue(BubblePlace.isDrag(0f, 30f, 12))
    assertFalse(BubblePlace.isDrag(8f, 4f, 12))
  }

  @Test fun `the bubble shows only with a keyboard on an unlocked phone`() {
    assertTrue(BubblePlace.shows(keyboardTop = 1500, locked = false))
    assertFalse(BubblePlace.shows(keyboardTop = null, locked = false))
    // The lock screen's password keyboard: no bubble, so no clip list over the lock screen.
    assertFalse(BubblePlace.shows(keyboardTop = 1500, locked = true))
  }

  @Test fun `the open list closes when the phone turns, and stays on the same screen`() {
    assertFalse(BubblePlace.panelStale(screenW, screenH, screenW, screenH))
    assertTrue(BubblePlace.panelStale(screenW, screenH, screenH, screenW))
    assertTrue(BubblePlace.panelStale(2400, 1080, 1080, 2400))
  }

  @Test fun `saved texts and recent clips each get a heading, and none without saved texts`() {
    fun headings(saved: Int, rows: Int) = (0 until rows).map { BubblePlace.heading(it, saved) }
    assertEquals(listOf("Saved texts", null, "Recent clips", null), headings(saved = 2, rows = 4))
    assertEquals(listOf<String?>("Saved texts"), headings(saved = 1, rows = 1))
    assertEquals(listOf<String?>(null, null, null), headings(saved = 0, rows = 3))
  }

  @Test fun `the list shows the first text clips even when other kinds come first`() {
    // 50 pinned images and passwords, then 60 text clips: the list still has 50 text clips to paste.
    val rows = List(30) { "image" } + List(20) { "secret" } + List(60) { "text" } + listOf("code")
    val picked = BubblePlace.panelRows(rows.withIndex().asSequence(), { it.value }, 50)
    assertEquals(50, picked.size)
    assertTrue(picked.all { it.value == "text" })
    assertEquals(50, picked.first().index)
    assertEquals(emptyList<String>(), BubblePlace.panelRows(sequenceOf("code", "image"), { it }, 50))
  }
}
