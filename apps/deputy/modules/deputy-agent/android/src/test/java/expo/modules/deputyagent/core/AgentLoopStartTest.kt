package expo.modules.deputyagent.core

import kotlinx.coroutines.launch
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** P2: the app that was open before a task is the owner's business: nothing of it goes to the AI provider until Deputy opens an app. */
class AgentLoopStartTest {
  private val before = page("com.private", "Private", "Spent today 4,250", "Rent", "Doctor", "Notes", "More")
  private val shop = page("com.shop", "Shop", "Deals", "Orders", "Cart", "Search", "Help")

  private val events = mutableListOf<RunEvent>()
  private lateinit var gates: Gates

  private fun TestScope.loop(device: Device, model: LlmProvider, showStart: Boolean = false): AgentLoop {
    val policy = Policy({ if (it == "com.vault") TrustLevel.BLOCKED else TrustLevel.STANDARD }, null, "com.haroon.deputy")
    gates = Gates(now = { testScheduler.currentTime })
    return AgentLoop(
      "r1", device, model, gates, policy, Guard(Caps(), Prices(1.0, 0.1, 2.0), { testScheduler.currentTime }, 0.0),
      ObservationBuilder(policy, "Deputy"), "SYSTEM", events::add, code = { RUN_CODE }, showStart = showStart, now = { testScheduler.currentTime },
    )
  }

  @Test fun neitherTextNorPictureOfTheAppThatWasOpenReachesTheProviderBeforeAnAppIsOpened() = runTest {
    val device = PagePhone({ before }) { if (it is Action.OpenApp) screen = { shop } }
    val model = Turns(turn("phone_info"), turn("open_app", """{"name":"Shop"}"""), finish("x"))
    loop(device, model).run("open the shop and tell me about my orders")
    for (i in 0..1) for (leak in listOf("4,250", "Rent", "Private", "com.private", "data:image")) assertFalse("$leak in message $i", model.seen[i].contains(leak))
    assertEquals(0, device.shots)
    assertTrue("the app Deputy opened is read", model.seen[2].contains("Orders"))
    assertFalse(model.seen[2].contains("4,250"))
  }

  private val leaks = listOf("4,250", "Rent", "Private", "com.private", "data:image")

  @Test fun aStepOnTheUnseenScreenDoesNothingAndSaysHowToGoOn() = runTest {
    val device = PagePhone({ before })
    val model = Turns(turn("scroll", """{"direction":"down"}"""), turn("tap", """{"index":1}"""), turn("press", """{"button":"recents"}"""), turn("look"), finish("x"))
    loop(device, model).run("t")
    assertTrue(device.performed.isEmpty())
    assertEquals(0, device.shots)
    assertTrue(model.seen[1].contains("read_screen"))
    for (sent in model.seen) for (leak in leaks) assertFalse(leak, sent.contains(leak))
    assertFalse("a refused tap names no element", events.toString().contains("Rent"))
  }

  @Test fun anAppThatDoesNotComeForwardLeavesTheOldOneUnseen() = runTest {
    val model = Turns(turn("open_app", """{"name":"Shop"}"""), finish("x"))
    loop(PagePhone({ before }), model).run("t")
    for (leak in leaks) assertFalse(leak, model.seen[1].contains(leak))
  }

  @Test fun openingTheAppThatWasAlreadyInFrontShowsIt() = runTest {
    val model = Turns(turn("open_app", """{"name":"Private"}"""), finish("x"))
    loop(PagePhone({ before }), model).run("open Private and read my rent")
    assertFalse(model.seen[0].contains("Rent"))
    assertTrue(model.seen[1].contains("Rent"))
  }

  @Test fun aBlockedAppThatWasOpenIsNotEvenMentioned() = runTest {
    val vault = page("com.vault", "Vault", "Passwords")
    val device = PagePhone({ vault }) { if (it == Action.Press(Button.BACK)) screen = { before } }
    val model = Turns(finish("x"))
    loop(device, model).run("t")
    assertFalse(model.seen[0], model.seen[0].contains("blocked") || model.seen[0].contains("Vault"))
  }

  @Test fun aCopyInAnotherAppNeitherPressesBackNorEndsTheRun() = runTest {
    // Clipboard's 1 px window has the focus after a copy (CaptureService.withFocus), over the app that Deputy works in.
    val windows = listOf(
      DeviceRules.Pane(active = true, overlay = true) to page("com.vault", "Clipboard", "PK00 SAVED TEXT"),
      DeviceRules.Pane(app = true) to shop,
    )
    val device = PagePhone({ windows[DeviceRules.front(windows.map { it.first })!!].second })
    val model = Turns(finish("x"))
    assertEquals(RunStatus.DONE, loop(device, model, showStart = true).run("what is on this screen").status)
    assertTrue(device.performed.toString(), device.performed.isEmpty())
    assertEquals("the picture is still taken", 1, device.shots)
    assertTrue(model.seen[0].contains("Orders"))
    assertFalse(model.seen[0].contains("SAVED TEXT"))
  }

  @Test fun aTaskAboutTheOpenScreenShowsItAsBefore() = runTest {
    val model = Turns(finish("x"))
    loop(PagePhone({ before }), model, showStart = true).run("what is on this screen")
    assertTrue(model.seen[0].contains("Rent") && model.seen[0].contains("data:image"))
    assertFalse("nothing to ask for", "read_screen" in model.tools[0])
  }

  @Test fun readScreenShowsTheOpenAppOnlyAfterTheOwnersYes() = runTest {
    val model = Turns(turn("read_screen"), finish("x"))
    launch { loop(PagePhone({ before }), model).run("who wrote it") }
    runCurrent()
    val gate = gates.pending()!!
    assertEquals(GateKind.CONFIRM to "Read the screen that is open in Private", gate.kind to GateCopy.what(gate))
    assertEquals(1, model.seen.size)
    gates.resolve(gate.id, approve = true, text = null)
    advanceUntilIdle()
    assertTrue(model.seen[1].contains("Rent"))
  }

  @Test fun aNoToReadScreenEndsTheRunWithNothingSent() = runTest {
    val model = Turns(turn("read_screen"))
    launch { loop(PagePhone({ before }), model).run("who wrote it") }
    runCurrent()
    gates.resolve(gates.pending()!!.id, approve = false, text = null)
    advanceUntilIdle()
    assertEquals(RunStatus.DECLINED, events.filterIsInstance<RunEvent.Finished>().single().status)
    assertEquals(1, model.seen.size)
  }

  @Test fun aYesCoversOnlyTheAppTheOwnerWasAskedAbout() = runTest {
    val device = PagePhone({ before })
    val model = Turns(turn("read_screen"), finish("x"))
    launch { loop(device, model).run("who wrote it") }
    runCurrent()
    device.screen = { page("com.mail", "Mail", "Salary letter") }
    gates.resolve(gates.pending()!!.id, approve = true, text = null)
    advanceUntilIdle()
    assertFalse(model.seen[1].contains("Salary letter"))
  }

  /** `front` on the top half and `other` on the bottom half, as in split screen. */
  private fun split(front: Screen, other: Screen) =
    front.copy(nodes = front.nodes + other.nodes, windows = listOf(Area(front.pkg, Bounds(0, 0, 1000, 1000)), Area(other.pkg, Bounds(0, 1000, 1000, 2000))))

  @Test fun theOldAppNextToTheOpenedOneInSplitScreenIsNotSentAsTextOrPicture() = runTest {
    val device = PagePhone({ split(before, shop) }) { if (it is Action.OpenApp) screen = { split(shop, before) } }
    val model = Turns(turn("open_app", """{"name":"Shop"}"""), turn("look"), finish("x"))
    loop(device, model).run("open the shop and tell me about my orders")
    assertTrue("the opened app is read", model.seen[1].contains("Orders"))
    for (sent in model.seen) for (leak in leaks) assertFalse(leak, sent.contains(leak))
    assertEquals("no picture while the old app shows", 0, device.shots)
  }

  @Test fun theOldAppStaysUnseenWhenItFillsTheScreenAgainAfterTheSplit() = runTest {
    val device = PagePhone({ before }) { if (it is Action.OpenApp) screen = { split(shop, before) } else if (it is Action.Press) screen = { before } }
    val model = Turns(turn("open_app", """{"name":"Shop"}"""), turn("press", """{"button":"back"}"""), finish("x"))
    loop(device, model).run("t")
    for (leak in leaks) assertFalse(leak, model.seen[2].contains(leak))
  }

  @Test fun aPanelOverTheOldAppShowsThePanelOnly() = runTest {
    val panel = page("com.android.settings", "Settings", "Wi-Fi", "Mobile data")
    // Android leaves the app behind out of the list when the panel takes every touch, so the panel's own size has to tell.
    for (windows in listOf(listOf(Area("com.android.settings", Bounds(0, 1200, 1000, 2000))), listOf(Area("com.android.settings", Bounds(0, 0, 1000, 2000)), Area("", Bounds(0, 0, 1000, 2000))))) {
      val device = PagePhone({ before }) { if (it is Action.OpenSettings) screen = { panel.copy(windows = windows) } }
      val model = Turns(turn("open_settings", """{"page":"internet"}"""), turn("look"), finish("x"))
      loop(device, model).run("t")
      assertTrue(model.seen[1].contains("Mobile data"))
      assertEquals(0, device.shots)
    }
  }

  @Test fun theHidingEndsOnceAnOpenedAppFillsTheScreen() = runTest {
    val mail = page("com.mail", "Mail", "Inbox", "Sent", "Drafts", "Search", "More")
    val device = PagePhone({ before }) { if (it is Action.OpenApp) screen = { shop } else if (it is Action.Tap) screen = { mail } }
    val model = Turns(turn("open_app", """{"name":"Shop"}"""), turn("tap", """{"index":4}"""), turn("look"), finish("x"))
    loop(device, model).run("t")
    assertTrue("an app that the opened one leads to is read", model.seen[2].contains("Inbox"))
    assertEquals(1, device.shots)
  }

  @Test fun aLaunchThatFailedEndsNothing() = runTest {
    // The app from before is itself the one asked for, but its launch failed; then the owner opens another app of theirs.
    val mail = page("com.mail", "Mail", "Salary letter", "Inbox", "Sent", "Drafts", "More")
    val device = PagePhone({ before }, reply = { "That app has no screen to open." })
    val model = Turns(turn("open_app", """{"name":"Private"}"""), turn("wait", """{"seconds":1}"""), finish("x"))
    device.onAction = { if (it is Action.Wait) screen = { mail } }
    loop(device, model).run("t")
    for (leak in leaks) assertFalse(leak, model.seen[1].contains(leak))
    assertFalse("an app Deputy never opened", model.seen[2].contains("Salary letter"))
  }

  @Test fun anAppTheShadeCoveredAtTheStartStaysUnseen() = runTest {
    val device = PagePhone({ page(SYSTEM_UI, "System UI", "Quick settings") }) { if (it is Action.OpenApp) screen = { before } } // the shade closes, the shop never comes
    val model = Turns(turn("open_app", """{"name":"Shop"}"""), finish("x"))
    loop(device, model).run("t")
    for (leak in leaks) assertFalse(leak, model.seen[1].contains(leak))
  }

  @Test fun anApprovedLinkWhoseAppIsUnknownKeepsTheOldAppHidden() = runTest {
    val device = PagePhone({ before }) { if (it is Action.OpenLink) screen = { split(page("android", "Android System", "Open with", "Browser"), before) } }
    val model = Turns(turn("open_link", """{"url":"https://shop.example"}"""), finish("x"))
    launch { loop(device, model).run("t") }
    runCurrent()
    gates.resolve(gates.pending()!!.id, approve = true, text = null)
    advanceUntilIdle()
    for (leak in leaks) assertFalse(leak, model.seen[1].contains(leak))
  }

  private val home = page("com.home", "Home", "Weather 21", "Clock", "Chat", "Maps", "Files")

  @Test fun oneBackFromTheOpenedAppDoesNotShowTheAppFromBefore() = runTest {
    val device = PagePhone({ before }) { if (it is Action.OpenApp) screen = { shop } else if (it is Action.Press) screen = { before } }
    val model = Turns(turn("open_app", """{"name":"Shop"}"""), turn("press", """{"button":"back"}"""), turn("look"), finish("x"))
    loop(device, model).run("t")
    assertTrue(model.seen[1].contains("Orders"))
    for (sent in model.seen) for (leak in leaks) assertFalse(leak, sent.contains(leak))
    assertEquals(0, device.shots)
  }

  @Test fun bothAppsOfASplitScreenAtTheStartStayUnseenAfterTheOpenedOneFilledIt() = runTest {
    val mail = page("com.mail", "Mail", "Salary letter")
    val device = PagePhone({ split(before, mail) }) { if (it is Action.OpenApp) screen = { shop } else if (it is Action.Press) screen = { mail } }
    val model = Turns(turn("open_app", """{"name":"Shop"}"""), turn("press", """{"button":"back"}"""), finish("x"))
    loop(device, model).run("t")
    assertFalse(model.seen[2].contains("Salary letter"))
  }

  @Test fun withoutKnowingWhatTheShadeCoveredOnlyOpenedAppsAreEverShown() = runTest {
    val device = PagePhone({ page(SYSTEM_UI, "System UI", "Quick settings") }) { if (it is Action.OpenApp) screen = { shop } else if (it is Action.Press) screen = { before } }
    val model = Turns(turn("open_app", """{"name":"Shop"}"""), turn("press", """{"button":"back"}"""), finish("x"))
    loop(device, model).run("t")
    assertTrue(model.seen[1].contains("Orders"))
    for (leak in leaks) assertFalse(leak, model.seen[2].contains(leak))
  }

  @Test fun aPanelOverTheAppFromBeforeGivesNoPictureLaterInTheRunEither() = runTest {
    val panel = page("com.android.settings", "Settings", "Wi-Fi", "Mobile data").copy(windows = listOf(Area("com.android.settings", Bounds(0, 1200, 1000, 2000))))
    val device = PagePhone({ before }) { a -> screen = { when (a) { is Action.OpenApp -> shop; is Action.Press -> before; else -> panel } } }
    val model = Turns(turn("open_app", """{"name":"Shop"}"""), turn("press", """{"button":"back"}"""), turn("open_settings", """{"page":"internet"}"""), turn("look"), finish("x"))
    loop(device, model).run("t")
    assertTrue(model.seen[3].contains("Mobile data"))
    assertEquals(0, device.shots)
  }

  @Test fun aYesToReadScreenShowsThatAppWithAPictureAndNoOther() = runTest {
    val device = PagePhone({ before }) { if (it is Action.Press) screen = { home } }
    val model = Turns(turn("read_screen"), turn("look"), turn("press", """{"button":"home"}"""), finish("x"))
    launch { loop(device, model).run("who wrote it") }
    runCurrent()
    gates.resolve(gates.pending()!!.id, approve = true, text = null)
    advanceUntilIdle()
    assertTrue(model.seen[1].contains("Rent"))
    assertEquals("the app the owner said yes to", 1, device.shots)
    assertFalse("the home screen behind it", model.seen[3].contains("Weather 21"))
  }

  @Test fun aLockInFrontOfTheOpenedAppIsNamedSoTheOwnerCanBeAsked() = runTest {
    val lock = page("com.miui.securitycenter", "Security", "Enter your pattern")
    val device = PagePhone({ before }) { if (it is Action.OpenApp) screen = { lock } }
    val model = Turns(turn("open_app", """{"name":"Shop"}"""), turn("ask_user", """{"question":"Please unlock the shop"}"""), finish("x"))
    launch { loop(device, model).run("t") }
    runCurrent()
    advanceTimeBy(5_000)
    runCurrent()
    assertTrue(model.seen[1].contains("lock") && model.seen[1].contains("permission prompt") && model.seen[1].contains("ask_user"))
    assertFalse(model.seen[1].contains("Enter your pattern"))
    device.screen = { shop } // the owner unlocked it
    gates.resolve(gates.pending()!!.id, approve = false, text = "Done")
    advanceUntilIdle()
    assertTrue(model.seen[2].contains("Orders"))
  }

  @Test fun aTaskThatOpensAnAppOrSendsAMessageIsNotAboutTheOpenScreen() {
    for (t in listOf(
      "Send Ali did you read this article", "Tell Sara I liked this page", "Message Ali: have you seen this article?", "Open the shop and close it if the app is already open",
      "If the app is already open, scroll down", "Reply to Ali that this chat is too long", "Email this page to Sara", "Ali ko bhejo yeh page dekho", "WhatsApp Ali this conversation is over",
      "Go to the shop and summarise this page", "Write \"read this article\" in my notes",
    )) assertFalse(t, StartScreen.asked(t, "on_demand", emptyList()))
  }

  @Test fun onlyTheOwnersOwnClearWordsShowTheOpenScreen() {
    val none = emptyList<String>()
    for (t in listOf(
      "Summarise this page", "Tell me what's on this screen", "What's on my screen?", "Use the current page", "The screen is already open, scroll down", "Read the article I have open",
      "yeh screen parho", "اس اسکرین پر کیا ہے", "ما معنى هذه الشاشة",
    )) assertTrue(t, StartScreen.asked(t, "on_demand", none))
    for (t in listOf(
      "Turn on the screen recorder", "How much screen time this week", "Lower this screen time limit", "Send this message to Ali", "What is on my list", "Open the shop", "Is the bank open",
    )) assertFalse(t, StartScreen.asked(t, "on_demand", none))
    assertFalse("a repeating task", StartScreen.asked("Summarise this page", "schedule", none))
    assertFalse("a task another app proposed", StartScreen.asked("Summarise this page", "proposed_task", none))
    assertFalse("shared text is what \"this\" means", StartScreen.asked("Summarise this page", "on_demand", listOf("text")))
  }

  // "Run now" on the skipped notification starts a task with the shade still open.
  @Test fun aTaskStartedFromTheShadeCanCloseItWithBack() = runTest {
    val device = PagePhone({ page(SYSTEM_UI, "System UI", "Quick settings") }) { if (it == Action.Press(Button.BACK)) screen = { before } else if (it is Action.OpenApp) screen = { shop } }
    val model = Turns(turn("press", """{"button":"back"}"""), turn("press", """{"button":"back"}"""), turn("open_app", """{"name":"Shop"}"""), finish("x"))
    loop(device, model).run("t")
    assertTrue(model.seen[0], model.seen[0].contains("ress back"))
    assertEquals("Back closes the shade, and is refused over the app behind it", listOf(Action.Press(Button.BACK), Action.OpenApp("com.shop")), device.performed)
    for (sent in model.seen) for (leak in leaks) assertFalse(leak, sent.contains(leak))
    assertTrue(model.seen[3].contains("Orders"))
  }
}
