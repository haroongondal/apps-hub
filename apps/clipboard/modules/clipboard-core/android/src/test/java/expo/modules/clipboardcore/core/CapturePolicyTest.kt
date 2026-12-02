package expo.modules.clipboardcore.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class CapturePolicyTest {
  private val now = 1_000_000L
  private val none = emptySet<String>()

  @Test fun `nothing is paused by default`() {
    assertFalse(CapturePolicy.paused(CapturePolicy.NOT_PAUSED, now))
    assertTrue(CapturePolicy.allows(CapturePolicy.NOT_PAUSED, now, "com.example.chat", none))
  }

  @Test fun `the three choices end at the right time`() {
    assertEquals(now + 600_000L, CapturePolicy.pauseUntil("10m", now))
    assertEquals(now + 3_600_000L, CapturePolicy.pauseUntil("1h", now))
    assertEquals(Long.MAX_VALUE, CapturePolicy.pauseUntil("until-resumed", now))
    assertNull(CapturePolicy.pauseUntil("forever", now))
  }

  @Test fun `a timed pause saves nothing until its end and then saves again`() {
    val until = CapturePolicy.pauseUntil("10m", now)!!
    assertFalse(CapturePolicy.allows(until, now, "com.example.chat", none))
    assertFalse(CapturePolicy.allows(until, until - 1, null, none))
    assertTrue(CapturePolicy.allows(until, until, "com.example.chat", none))
  }

  @Test fun `an until-resumed pause never ends by itself`() {
    assertTrue(CapturePolicy.paused(CapturePolicy.UNTIL_OFF, Long.MAX_VALUE - 1))
  }

  @Test fun `a listed app is never saved from but others are`() {
    val never = setOf("com.bank.app")
    assertFalse(CapturePolicy.allows(0, now, "com.bank.app", never))
    assertTrue(CapturePolicy.allows(0, now, "com.bank.app2", never))
    assertTrue(CapturePolicy.allows(0, now, null, never))
  }

  @Test fun `the menu path gets a plain reason for either refusal`() {
    assertEquals("Saving is paused. Resume it in Clipboard first.", CapturePolicy.refusal(CapturePolicy.UNTIL_OFF, now, "com.x.y", none))
    assertEquals("Clipboard never saves from this app.", CapturePolicy.refusal(0, now, "com.bank.app", setOf("com.bank.app")))
    assertNull(CapturePolicy.refusal(0, now, "com.x.y", setOf("com.bank.app")))
  }

  @Test fun `the list round-trips and drops anything that is not a package name`() {
    val stored = CapturePolicy.encode(setOf("com.b.app", "com.a.app", "not a package", "x"))
    assertEquals("com.a.app\ncom.b.app", stored)
    assertEquals(setOf("com.a.app", "com.b.app"), CapturePolicy.decode(stored + "\n\n  \n../evil"))
    assertEquals(none, CapturePolicy.decode(null))
  }

  @Test fun `adding and removing an app`() {
    val one = CapturePolicy.with(none, "com.a.app", true)
    assertEquals(setOf("com.a.app"), one)
    assertEquals(none, CapturePolicy.with(one, "com.a.app", false))
    assertEquals(none, CapturePolicy.with(none, "bad name", true))
  }

  @Test fun `after a refused copy the app-open read stores nothing`() {
    val refused = CapturePolicy.refusedAfterCopy(allowed = CapturePolicy.allows(0, now, "com.bank.app", setOf("com.bank.app")))
    assertTrue(refused)
    assertFalse(CapturePolicy.appOpenAllows(refused, 0, now, setOf("com.bank.app")))
  }

  @Test fun `an allowed copy afterwards clears the flag`() {
    val refused = CapturePolicy.refusedAfterCopy(allowed = CapturePolicy.allows(0, now, "com.chat.app", setOf("com.bank.app")))
    assertFalse(refused)
    assertTrue(CapturePolicy.appOpenAllows(refused, 0, now, setOf("com.bank.app")))
  }

  @Test fun `a copy made during a pause is not saved when the app opens after the pause ends`() {
    val until = CapturePolicy.pauseUntil("10m", now)!!
    val refused = CapturePolicy.refusedAfterCopy(CapturePolicy.allows(until, now, "com.chat.app", none))
    assertFalse(CapturePolicy.appOpenAllows(refused, until, until + 1, none))
  }

  @Test fun `with nothing refused the app-open read still follows the pause`() {
    assertTrue(CapturePolicy.appOpenAllows(false, 0, now, none))
    assertFalse(CapturePolicy.appOpenAllows(false, CapturePolicy.UNTIL_OFF, now, none))
  }
}
