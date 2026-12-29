package expo.modules.notchisland.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class NotchSwitchTest {
  private val never = NotchSwitch()

  @Test
  fun aNotchThatWasNeverOnIsNoNews() {
    val (s, tell) = never.seen(enabled = false, now = 10)
    assertEquals(never, s)
    assertFalse(tell)
    assertNull("off by choice", s.reported(enabled = false))
  }

  @Test
  fun goingOffIsToldOnceHoweverOftenItIsChecked() {
    val on = never.seen(enabled = true, now = 10)
    assertFalse(on.tell)
    val off = on.state.seen(enabled = false, now = 20)
    assertTrue(off.tell)
    assertEquals(20L, off.state.offSince)
    val again = off.state.seen(enabled = false, now = 30)
    assertFalse(again.tell)
    assertEquals("the first time it was found", 20L, again.state.offSince)
  }

  @Test
  fun turningItOnAgainStartsOver() {
    val off = NotchSwitch(wasOn = true).seen(enabled = false, now = 20).state
    val on = off.seen(enabled = true, now = 40)
    assertEquals(NotchSwitch(wasOn = true), on.state)
    assertFalse(on.tell)
    assertTrue(on.state.seen(enabled = false, now = 50).tell)
  }

  @Test
  fun keepItOffEndsTheMatter() {
    val kept = NotchSwitch(wasOn = true).seen(enabled = false, now = 20).state.keptOff()
    assertEquals(never, kept)
    assertFalse(kept.seen(enabled = false, now = 60).tell)
    assertNull(kept.reported(enabled = false))
  }

  @Test
  fun theHealthRowTellsWentOffFromOffByChoice() {
    val was = NotchSwitch(wasOn = true)
    assertEquals(true, was.reported(enabled = true))
    assertEquals("not looked at yet, but it was on", false, was.reported(enabled = false))
    assertEquals(false, was.seen(enabled = false, now = 20).state.reported(enabled = false))
    assertEquals("on, though Halo has not run since", true, never.reported(enabled = true))
  }

  private val ours = "com.haroon.halo/expo.modules.notchisland.android.NotchAccessibilityService"
  private fun change(before: String?, after: String?) = listChange(before, after, "com.haroon.halo", "expo.modules.notchisland.android.NotchAccessibilityService")

  @Test
  fun theListIsComparedInCounts() {
    assertEquals("only the Notch left", ListChange(notch = false, notchMoved = true, left = 0, joined = 0), change("a/.A:$ours:b/.B", "a/.A:b/.B"))
    assertEquals("all left together", ListChange(notch = false, notchMoved = true, left = 2, joined = 0), change("a/.A:$ours:b/.B", ""))
    assertEquals("one joined, the Notch stays", ListChange(notch = true, notchMoved = false, left = 0, joined = 1), change("a/.A:$ours", "a/.A:$ours:c/.C"))
    assertEquals("put back without the Notch", ListChange(notch = false, notchMoved = true, left = 1, joined = 0), change("a/.A:$ours:c/.C", "a/.A"))
    assertEquals("first service ever", ListChange(notch = true, notchMoved = true, left = 0, joined = 0), change(null, ours))
  }
}
