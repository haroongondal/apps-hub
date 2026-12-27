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

  // The settled mark is the time of the last refusal plus its grace. Every read compares it with the clipboard's own copy time
  // (ClipDescription.timestamp): the same clip, or an older one, is not saved; a newer copy (one the service missed, or made while it was off) is.
  private fun afterRefusal(at: Long) = at + CapturePolicy.REFUSED_GRACE_MS

  @Test fun `after a refused copy the app-open read stores nothing`() {
    assertFalse(CapturePolicy.allows(0, now, "com.bank.app", setOf("com.bank.app")))
    val refusedAt = afterRefusal(now)
    assertFalse(CapturePolicy.appOpenAllows(refusedAt, now - 50, 0, now + 60_000, setOf("com.bank.app")))
    assertFalse(CapturePolicy.appOpenAllows(refusedAt, now + CapturePolicy.REFUSED_GRACE_MS, 0, now + 60_000, none))
  }

  // An allowed event used to clear the mark, and an event can be a click that copied nothing: only the copy's own time tells.
  @Test fun `an allowed copy afterwards is saved because it is newer, and the refused one still is not`() {
    val refusedAt = afterRefusal(now)
    assertTrue(CapturePolicy.appOpenAllows(refusedAt, now + 3_000, 0, now + 3_000, setOf("com.bank.app")))
    assertFalse(CapturePolicy.appOpenAllows(refusedAt, now, 0, now + 3_000, setOf("com.bank.app")))
  }

  @Test fun `a newer copy the service never saw is saved on open, so the mark cannot block the app for good`() {
    assertTrue(CapturePolicy.appOpenAllows(now, now + CapturePolicy.REFUSED_GRACE_MS + 1, 0, now + 86_400_000L, none))
  }

  @Test fun `with a mark and no copy time the app-open read saves nothing`() {
    assertFalse(CapturePolicy.appOpenAllows(now, null, 0, now + 60_000, none))
    assertFalse(CapturePolicy.appOpenAllows(now, 0, 0, now + 60_000, none))
  }

  // Ruling: the clock going back after a refusal makes newer copies look older, so they wait for a copy the service sees (fail closed).
  @Test fun `after the clock went back a newer copy stays blocked until the service sees one`() {
    assertFalse(CapturePolicy.appOpenAllows(now, now - 3_600_000L, 0, now - 3_000_000L, none))
  }

  @Test fun `a copy made during a pause is not saved when the app opens after the pause ends`() {
    val until = CapturePolicy.pauseUntil("10m", now)!!
    assertFalse(CapturePolicy.allows(until, now, "com.chat.app", none))
    val refusedAt = afterRefusal(now)
    assertFalse(CapturePolicy.appOpenAllows(refusedAt, now - 10, until, until + 1, none))
  }

  // An app's own Copy button gives no signal, so a copy made with it during a pause left no refused mark.
  @Test fun `a copy the service missed during a pause is not saved after the pause ends`() {
    val until = CapturePolicy.pauseUntil("10m", now)!!
    assertFalse(CapturePolicy.appOpenAllows(0, now + 1_000, until, until + 1, none))
    assertFalse("copied as the pause ended", CapturePolicy.appOpenAllows(0, until, until, until + 1, none))
    assertFalse("no copy time", CapturePolicy.appOpenAllows(0, null, until, until + 1, none))
    assertTrue("copied after the pause", CapturePolicy.appOpenAllows(0, until + 1, until, until + 2, none))
  }

  @Test fun `a copy time ahead of the clock is not saved`() {
    assertFalse("the clock went back since the copy", CapturePolicy.appOpenAllows(0, now + 1, 0, now, none))
  }

  @Test fun `after the clock went back the mark comes back to now, so new copies are saved and the old one is not`() {
    val back = now - 60_000L
    val mark = CapturePolicy.settled(afterRefusal(now), back)
    assertEquals(back, mark)
    assertFalse(CapturePolicy.appOpenAllows(mark, back - 5, 0, back + 10, none))
    assertTrue(CapturePolicy.appOpenAllows(mark, back + 5, 0, back + 10, none))
    assertEquals("a refusal's own grace is not a clock change", afterRefusal(now), CapturePolicy.settled(afterRefusal(now), now))
  }

  @Test fun `with nothing refused the app-open read still follows the pause`() {
    assertTrue(CapturePolicy.appOpenAllows(0, now, 0, now, none))
    assertFalse(CapturePolicy.appOpenAllows(0, now, CapturePolicy.UNTIL_OFF, now, none))
  }

  // Ruling: the pause is a wall-clock end time. The clock going back makes it last longer (fail closed); the clock going forward ends it early,
  // which no stored time can tell apart from a real hour passing.
  @Test fun `a timed pause follows the wall clock both ways`() {
    val until = CapturePolicy.pauseUntil("1h", now)!!
    assertTrue(CapturePolicy.paused(until, now - 86_400_000L))
    assertFalse(CapturePolicy.paused(until, now + 3_600_000L))
    assertTrue(CapturePolicy.paused(CapturePolicy.UNTIL_OFF, Long.MAX_VALUE - 1))
  }

  @Test fun `a choice is matched exactly, so nothing is paused by a near miss`() {
    for (bad in listOf("", "10M", " 10m", "10m ", "1H", "until_resumed", "Until-resumed", "60m")) assertNull(bad, CapturePolicy.pauseUntil(bad, now))
  }

  @Test fun `the stored list survives Windows line ends and spaces and still drops junk`() {
    assertEquals(setOf("com.a.app", "com.b.app"), CapturePolicy.decode("com.a.app\r\n  com.b.app  \r\ncom.a.app"))
    assertEquals(none, CapturePolicy.decode("com\n.app\ncom.\n.com.a\ncom..a\ncom.a.app;rm"))
    assertEquals(none, CapturePolicy.decode("کام.بینک.ایپ"))
  }

  @Test fun `the list matches a package exactly, never a prefix or another case`() {
    val never = setOf("com.bank.app")
    for (src in listOf("com.bank", "com.bank.app2", "COM.BANK.APP", "com.bank.app ", "")) assertTrue(src, CapturePolicy.allows(0, now, src, never))
    assertFalse(CapturePolicy.allows(0, now, "com.bank.app", never))
  }

  // Strongroom marks its copy sensitive and wipes it after 30 s. The service saw the copy and allowed it, the save refused Strongroom, and
  // the read when the app opened then saved it as a hidden row (source unknown there).
  @Test fun `a copy from Strongroom is refused everywhere, so the app-open read does not save it either`() {
    val strongroom = "com.haroon.strongroom"
    assertFalse(CapturePolicy.allows(0, now, strongroom, emptySet()))
    assertEquals("Clipboard never saves from this app.", CapturePolicy.refusal(0, now, strongroom, emptySet()))
    assertFalse(CapturePolicy.appOpenAllows(afterRefusal(now), now, 0, now + 5_000, emptySet()))
    // Removing every listed app never lets Strongroom through.
    assertFalse(CapturePolicy.allows(0, now, strongroom, CapturePolicy.with(setOf(strongroom), strongroom, false)))
  }
}
