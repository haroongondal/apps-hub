package expo.modules.deputyagent.core

import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class DeviceRulesTest {
  private val screen = Bounds(0, 0, 1000, 2000)
  private val send = NodeRef("com.chat", "Send", null, null, "id/send", Bounds(0, 0, 10, 10), clickable = true, depth = 3)

  @Test fun aSwipeCrossesTheMiddleTowardsItsDirection() {
    assertEquals(listOf(500, 1600, 500, 400), DeviceRules.line(screen, Direction.UP).toList())
    assertEquals(listOf(800, 1000, 200, 1000), DeviceRules.line(screen, Direction.LEFT).toList())
  }

  @Test fun scrollingDownMovesTheFingerUp() {
    assertEquals(DeviceRules.line(screen, Direction.UP).toList(), DeviceRules.scrollLine(screen, Direction.DOWN).toList())
    assertEquals(DeviceRules.line(screen, Direction.LEFT).toList(), DeviceRules.scrollLine(screen, Direction.RIGHT).toList())
  }

  @Test fun anAppIsFoundByLabelPackageOrABrandInsideItsPackage() {
    val alfa = "com.base.bankalfalah"
    assertTrue("brand name inside the package", DeviceRules.appMatches("Alfalah", alfa, "Alfa"))
    assertTrue("spaces dropped", DeviceRules.appMatches("Bank Alfalah", alfa, "Alfa"))
    assertTrue("label", DeviceRules.appMatches("alfa", alfa, "Alfa"))
    assertTrue("exact package", DeviceRules.appMatches(alfa, alfa, "Alfa"))
    assertFalse("3 letters match only labels", DeviceRules.appMatches("com", alfa, "Alfa"))
    assertFalse(DeviceRules.appMatches("Meezan", alfa, "Alfa"))
  }

  @Test fun theBrokerAppIsFoundByWhatTheOwnerCallsIt() {
    for (said in listOf("broker", "my broker account", "Broker app", "stocks", "Stock")) assertTrue(said, DeviceRules.appMatches(said, DefaultTrust.BROKER, "Sample"))
    for (said in listOf("Shutterstock", "stockings", "bank", "Chat")) assertFalse(said, DeviceRules.appMatches(said, DefaultTrust.BROKER, "Sample"))
    assertFalse("and no other app is", DeviceRules.appMatches("broker", "com.example.notes", "Notes"))
  }

  @Test fun aFrameIsBlankOnlyWhenEverySampleIsNearBlack() {
    assertTrue(DeviceRules.isBlank(intArrayOf(0xFF000000.toInt(), 0xFF050505.toInt())))
    assertFalse(DeviceRules.isBlank(intArrayOf(0xFF000000.toInt(), 0xFF000080.toInt())))
    assertFalse(DeviceRules.isBlank(intArrayOf()))
  }

  private val app = DeviceRules.Pane(app = true)
  private val focusedOverlay = DeviceRules.Pane(active = true, overlay = true)
  private val statusBar = DeviceRules.Pane()

  @Test fun anOverlayWithTheFocusIsNotTheAppInFront() {
    assertEquals("the app it lies on", 2, DeviceRules.front(listOf(focusedOverlay, statusBar, app, app)))
    assertEquals("the open shade over the app", 1, DeviceRules.front(listOf(focusedOverlay, DeviceRules.Pane(full = true), app)))
    assertNull("nothing under it that is an app", DeviceRules.front(listOf(focusedOverlay, statusBar)))
  }

  @Test fun anOverlayThatTakesTheFocusLeavesTheSameAppInFront() {
    for ((windows, front) in listOf(listOf(app) to 0, listOf(statusBar, app, app) to 1, listOf(DeviceRules.Pane(full = true), app) to 0)) {
      val before = listOf(DeviceRules.Pane(overlay = true)) + windows.mapIndexed { i, w -> w.copy(active = i == front) }
      assertEquals("$windows", front + 1, DeviceRules.front(before))
      assertEquals("$windows", front + 1, DeviceRules.front(listOf(focusedOverlay) + windows))
    }
    assertNull("no window has the focus", DeviceRules.front(listOf(app)))
    assertNull(DeviceRules.front(emptyList()))
  }

  @Test fun theAppUnderAnOverlayIsTheTopOneByLayerNotByListOrder() =
    assertEquals(1, DeviceRules.front(listOf(app.copy(layer = 1), app.copy(layer = 3), focusedOverlay.copy(layer = 9), app.copy(layer = 2))))

  private val clipList = Bounds(30, 900, 970, 1400)

  private val named = mutableListOf<Int>()

  /** What a finger along `line` does, with the overlays' ids as their names; 9 is Deputy's own chip. */
  private suspend fun touch(line: IntArray, vararg overlays: DeviceRules.Overlay) =
    DeviceRules.touch(line, setOf("com.chat"), { listOf("com.chat") }, own = 9, { overlays.toList() }, { o -> "App ${o.id}".also { named += o.id } }) { "Done." }

  @Test fun anOverlayThatOpensWhileTheWindowsAreLookedAtStopsTheFingerToo() = runTest {
    for (waits in listOf(false, true)) {
      var looks = 0
      val open = { if (looks == if (waits) 2 else 1) listOf(DeviceRules.Overlay(1, clipList, layer = 5)) else emptyList() }
      val said = DeviceRules.touch(
        intArrayOf(500, 1000, 500, 1000), setOf("com.chat"), { if (++looks == 1 && waits) listOf("com.chat", "") else listOf("com.chat") }, own = 9, open, { "App ${it.id}" },
      ) { error("a finger went down on it") }
      assertEquals("waits $waits", DeviceRules.inTheWay("App 1"), said)
    }
  }

  @Test fun noFingerGoesDownOnAnotherAppsOverlay() = runTest {
    val list = DeviceRules.Overlay(1, clipList, layer = 5)
    val tap = intArrayOf(500, 1000, 500, 1000)
    assertEquals(DeviceRules.inTheWay("App 1"), touch(tap, list))
    assertEquals("a swipe that starts on it", DeviceRules.inTheWay("App 1"), touch(DeviceRules.line(screen, Direction.LEFT), list))
    assertEquals("the one on top is named", DeviceRules.inTheWay("App 2"), touch(tap, list, list.copy(id = 2, layer = 6)))
    assertEquals("beside it", "Done.", touch(intArrayOf(500, 1500, 500, 1500), list))
    assertEquals("Deputy's own chip", "Done.", touch(tap, list.copy(id = 9)))
    assertEquals("under Deputy's own chip", DeviceRules.inTheWay("App 1"), touch(tap, list, list.copy(id = 9, layer = 7)))
    assertTrue("a refusal reads as a step that didn't run", DeviceRules.inTheWay(null).startsWith("not run: another app's"))
  }

  @Test fun aGestureThatOnlyPassesOrEndsOnAnOverlayGoesToTheAppItStartsOn() = runTest {
    val card = DeviceRules.Overlay(1, Bounds(100, 0, 900, 450), layer = 5)
    assertEquals("Done.", touch(DeviceRules.line(screen, Direction.UP), card))
    assertEquals("Done.", touch(DeviceRules.line(screen, Direction.UP), card.copy(bounds = clipList)))
  }

  @Test fun anOverlayThatIsNotHitIsNeverAskedForItsName() = runTest {
    touch(intArrayOf(500, 1500, 500, 1500), DeviceRules.Overlay(1, clipList, layer = 5))
    assertEquals(emptyList<Int>(), named)
    touch(intArrayOf(500, 1000, 500, 1000), DeviceRules.Overlay(1, clipList, layer = 5), DeviceRules.Overlay(2, Bounds(0, 0, 100, 100), layer = 6))
    assertEquals(listOf(1), named)
  }

  @Test fun anOverlayIsPaintedOutWhereItWasBeforeAndAfterTheCapture() = runTest {
    val bubble = Area("com.haroon.clipboard", Bounds(850, 1300, 950, 1400))
    var overlays = listOf(bubble)
    val painted = mutableListOf<Bounds>()
    val shot = DeviceRules.picture({ overlays }, { "IMG".also { overlays = listOf(Area("com.haroon.clipboard", clipList)) } }) { _, b -> painted += b }
    assertEquals("IMG", shot)
    assertEquals(listOf(bubble.bounds, clipList), painted)
    assertNull("no picture, nothing to paint", DeviceRules.picture<String>({ overlays }, { null }) { _, _ -> error("painted") })
  }

  @Test fun onlyBlockedAndUnnamedOverlaysAreOffLimits() {
    val at = { pkg: String, y: Int -> Area(pkg, Bounds(0, y, 100, y + 50)) }
    val clipboard = at("com.haroon.clipboard", 0)
    val unnamed = at("", 100)
    assertEquals(
      listOf(clipboard, unnamed),
      DeviceRules.offLimits(listOf(clipboard, unnamed, at("com.haroon.halo", 200), at("com.haroon.deputy", 300)), "com.haroon.deputy", TrustTable("com.haroon.deputy", emptyMap())::level),
    )
  }

  @Test fun theLiveNodeIsFoundByWhereItIsAndItsOwnWords() {
    val raw = listOf(send.copy(depth = 2), send)
    assertEquals(1, DeviceRules.find(raw, send))
    assertNull(DeviceRules.find(raw, send.copy(bounds = Bounds(0, 0, 10, 11))))
    assertNull("other words", DeviceRules.find(raw, send.copy(text = "Delete")))
    val row = send.copy(text = null)
    assertEquals("a row that the observation gave its children's words", 0, DeviceRules.find(listOf(row, send.copy(depth = 4)), row.copy(childText = "Send")))
    val pin = send.copy(text = "1234", password = true)
    assertEquals("a password that the observation dropped", 0, DeviceRules.find(listOf(pin), pin.copy(text = null)))
  }

  @Test fun aNodeIsStaleWhenItsIdTextDescriptionOrBoundsChanged() {
    assertFalse(DeviceRules.changed(send, send.copy(clickable = false, depth = 9)))
    assertTrue(DeviceRules.changed(send, send.copy(text = "Delete")))
    assertTrue(DeviceRules.changed(send, send.copy(desc = "Delete")))
    assertTrue(DeviceRules.changed(send, send.copy(viewId = "id/delete")))
    assertTrue(DeviceRules.changed(send, send.copy(bounds = Bounds(1, 0, 10, 10))))
    assertTrue(DeviceRules.changed(send, send.copy(pkg = "com.other")))
  }

  @Test fun theNextAlarmNamesTheAppThatSetItUnlessThatAppIsBlocked() {
    assertEquals("none", DeviceRules.nextAlarm(null, "Islam360", blocked = false))
    assertEquals("Thursday 18:41, set by Islam360", DeviceRules.nextAlarm("Thursday 18:41", "Islam360", blocked = false))
    assertEquals("Thursday 18:41, set by another app", DeviceRules.nextAlarm("Thursday 18:41", "Vault", blocked = true))
    assertEquals("Thursday 18:41", DeviceRules.nextAlarm("Thursday 18:41", null, blocked = false))
  }

  @Test fun anApprovedElementIsFoundAgainByWhatItIsAfterItMoved() {
    val moved = send.copy(bounds = Bounds(0, 1800, 10, 1810), depth = 5)
    assertEquals(moved, DeviceRules.relocate(listOf(send.copy(text = "Archive"), moved), send))
    assertNull("two matches", DeviceRules.relocate(listOf(moved, moved.copy(bounds = Bounds(0, 0, 5, 5))), send))
    assertNull("another app", DeviceRules.relocate(listOf(moved.copy(pkg = "com.other")), send))
    assertNull("now editable", DeviceRules.relocate(listOf(moved.copy(editable = true)), send))
    val bare = send.copy(text = null, viewId = null)
    assertNull("nothing to know it by", DeviceRules.relocate(listOf(bare), bare))
  }

  @Test fun anApprovedElementMustMatchInEverythingButWhereItIs() {
    val moved = send.copy(bounds = Bounds(0, 1800, 10, 1810), depth = 5)
    listOf(moved.copy(desc = "Send to Bob"), moved.copy(checked = true), moved.copy(visible = false), moved.copy(hint = "h"), moved.copy(childText = "x"))
      .forEach { assertNull(it.toString(), DeviceRules.relocate(listOf(it), send)) }
  }

  @Test fun settleWaitsForQuietButNotForever() = runTest {
    var last = 0L
    val now = { testScheduler.currentTime }
    DeviceRules.settle({ last }, now)
    assertEquals(400L, now())

    val s = now()
    launch { delay(300); last = testScheduler.currentTime }
    DeviceRules.settle({ last }, now)
    assertEquals(s + 700, now())

    val busy = now()
    val events = launch { while (true) { last = testScheduler.currentTime; delay(100) } }
    DeviceRules.settle({ last }, now)
    assertEquals(busy + 3_000, now())
    events.cancel()
  }

  @Test fun onlySomethingAFingerCanSetCountsAsSettingAValue() {
    for (c in listOf("android.widget.SeekBar", "android.widget.RatingBar", "android.widget.NumberPicker")) assertEquals(c, true, DeviceRules.adjusts(c, hasRange = false, settable = false))
    assertEquals("a slider an app drew itself", true, DeviceRules.adjusts("com.example.Dial", hasRange = true, settable = false))
    assertEquals(true, DeviceRules.adjusts("android.widget.ProgressBar", hasRange = true, settable = true))
    assertEquals("a bar that only shows how much data is used", false, DeviceRules.adjusts("android.widget.ProgressBar", hasRange = true, settable = false))
    for (c in listOf("androidx.recyclerview.widget.RecyclerView", "android.widget.ListView", "androidx.viewpager.widget.ViewPager", "android.widget.ScrollView", null)) {
      assertEquals("$c", false, DeviceRules.adjusts(c, hasRange = false, settable = false))
    }
  }
}
