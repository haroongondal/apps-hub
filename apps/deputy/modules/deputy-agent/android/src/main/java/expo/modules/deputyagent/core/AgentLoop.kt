package expo.modules.deputyagent.core

import java.time.ZoneId
import java.util.Locale
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.ensureActive

/** The phone, as the loop sees it. `read` is only called after `Policy.preObserve` allowed the app in front. */
interface Device {
  suspend fun foregroundPkg(): String
  fun read(): Screen
  suspend fun screenshot(): String?
  fun resolveApp(name: String): List<Pair<String, String>>
  fun resolveLink(url: String): String?
  /** The clock app that would take an alarm or timer. */
  fun resolveClock(): String?
  /** The gallery app, whose trust and the task's apps make_video is judged by. */
  fun resolveGallery(): String?
  /** Android version, battery, storage, next alarm, network and time; reads no app's screen. */
  fun info(): String
  /** Matching contacts with their numbers, or why there are none. */
  fun contacts(name: String): String
  /** The app that keeps the contacts, judged before they're read. */
  fun resolveContacts(): String?
  /**
   * The element [target] of the last read as it is at this moment, first, and all that lies in it; null when it is gone or has changed itself.
   * It and the next `read` take nothing from what Android remembers.
   */
  suspend fun fresh(target: NodeRef): List<NodeRef>?
  suspend fun perform(action: Action, target: NodeRef?): String
  suspend fun settle()
  /** File names of photos added to the phone since `sinceMs`, oldest first; empty without photo access. */
  fun newPhotos(sinceMs: Long): List<String>
}

enum class RunStatus { DONE, FAILED, STOPPED, DECLINED, CAPPED, INTERRUPTED }

data class RunResult(val status: RunStatus, val summary: String?)

sealed interface RunEvent {
  /** `modelMs` is the model call that chose the step, `actMs` the action plus the wait for the screen to settle. */
  data class Step(
    val runId: String, val n: Int, val app: String, val action: String, val verdict: String, val result: String, val costUsd: Double,
    val modelMs: Long = 0, val actMs: Long = 0,
  ) : RunEvent
  data class GateOpened(val gate: Gate) : RunEvent
  data class Finished(val runId: String, val status: RunStatus, val summary: String?, val costUsd: Double) : RunEvent
}

class AgentLoop(
  private val runId: String,
  private val device: Device,
  private val provider: LlmProvider,
  private val gates: Gates,
  private val policy: Policy,
  private val guard: Guard,
  private val observer: ObservationBuilder,
  private val systemPrompt: String,
  private val emit: (RunEvent) -> Unit,
  /** False for a model that can't read images: no screenshot is ever taken or sent. */
  private val images: Boolean = true,
  /** The run's fence code (TagFence); SecureRandom unless a test gives one. */
  code: () -> String = TagFence::fresh,
  /** True only when the owner's task is about the screen they have open (StartScreen.asked); else that app is never sent. */
  showStart: Boolean = false,
  /** Without one, add_event is refused. */
  private val calendar: CalendarBook? = null,
  /** Told every page the model is shown that needs no wait or stood still for it. It goes nowhere from here. */
  private val onPage: (Observation) -> Unit = {},
  private val zone: () -> ZoneId = ZoneId::systemDefault,
  private val now: () -> Long = System::currentTimeMillis,
) {
  private val code = TagFence.check(code())
  // Only the latest screen is sent in full (`shorten`), which keeps a 30-step run well inside the model's window.
  private val history = mutableListOf<Msg>()
  private var modelMs = 0L
  private var actMs = 0L
  private var verdict = "" // of the latest logged step, so a batch only goes on after a step that simply ran
  private val start = StartScreen(showStart)
  private val settled = mutableSetOf<String>() // pages that stood still while they were waited for, by PageCheck.steady
  private var waited = 0L
  private var unsure: String? = null // an answer sent back for another look, told if the run then ends without one
  private val made = mutableListOf<String>() // videos make_video saved, named again if the run ends without finishing

  /** `memory` is `RunStore.recall`'s record of earlier runs: data, sent after the task in its own message. */
  suspend fun run(task: String, memory: String? = null, untrusted: List<String> = emptyList()): RunResult {
    history += Msgs.system(systemPrompt + "\n" + TagFence.rule(code))
    history += Msgs.user("The owner's task: $task")
    // Its steps hold labels from other apps' screens, so they never share the message that carries the owner's words.
    // A suggestion run's task is the same text every time, so recall would hand it another chat's route.
    memory?.takeIf { untrusted.isEmpty() }?.let { m ->
      history += Msgs.user(TagFence.open("memory", code) + m.removePrefix("<memory>").removeSuffix("</memory>") + TagFence.close("memory", code))
    }
    // Other people's words (a message being answered): one message each, in a wrapper whose code they can't guess, `<` escaped too.
    untrusted.forEach { history += Msgs.user(TagFence.open("notification", code) + it.replace("<", "&lt;") + TagFence.close("notification", code)) }
    var backs = 0
    var note = ""
    var prevScreen: String? = null
    var unchanged = 0
    var look = true
    var recents = false
    var recentsPkg: String? = null
    var last: Pair<String, Call>? = null
    var repeats = 0
    val cycle = ArrayDeque<Pair<String, Call>>() // the latest steps with their screens, to catch going back and forth
    var shown = -1 // where the full screen sits in history, and its shortened form
    var stub = ""
    val started = now()
    var photos = emptySet<String>()
    val answer = AnswerCheck(task, code)
    try {
      while (true) {
        guard.tripped()?.let { return end(RunStatus.CAPPED, guard.describe(it)) }
        val (front, obs, hidden) = readPage(answer)
        if (obs == null) {
          if (backs == 2) return end(RunStatus.FAILED, "A blocked app stayed on screen, so Deputy stopped without reading it.")
          backs++
          val own = front == policy.self
          val first = guard.steps == 0
          // When the owner taps Run, Back returns to the screen they left for Deputy ("the screen is already open", 0.2.1 phone
          // test). Later in a run Deputy gets Home, since Back could close one of its sheets; so does what that first Back reached.
          val home = if (own) !(first && backs == 1) else first && backs == 2
          if (own && !home) backTo(null) else perform(Action.Press(if (home) Button.HOME else Button.BACK), null)
          note = when {
            start.pending -> "" // not even that the app that is open is a blocked one
            own && home -> "Deputy's own screen was in front, so Deputy went to the home screen.\n"
            own -> "Deputy's own screen was in front, so Deputy pressed Back to return to the app before it.\n"
            home -> "A blocked app was in front, so Deputy went to the home screen without reading it.\n"
            else -> "A blocked app was in front, so Deputy pressed Back without reading it.\n"
          }
          continue
        }
        backs = 0
        unchanged = if (obs.text == prevScreen) unchanged + 1 else 0
        prevScreen = obs.text
        val wanted = images && (look || obs.labelled < 5 || unchanged >= 2)
        // Recents shows other apps' last screens, Deputy's and blocked ones included, until another app comes forward.
        if (recents) recentsPkg = obs.context.pkg else if (obs.context.pkg != recentsPkg) recentsPkg = null
        recents = false
        // Still the app that was read: one that closed itself leaves the home screen, whose widgets screenshotSafe has not looked at.
        val safe = obs.screenshotSafe && recentsPkg == null && obs.context.pkg != SYSTEM_UI && device.foregroundPkg() == obs.context.pkg
        val shot = if (wanted && safe && start.picture) device.screenshot() else null
        look = false
        val withheld = when {
          hidden -> StartScreen.note(obs.context.pkg)
          !images && obs.labelled < 5 -> "\n(Little text on this screen, and this model can't see screenshots.)"
          wanted && (!safe || !start.picture) -> "\n(No screenshot: another app's private content may be on screen.)"
          wanted && shot == null -> "\n(No screenshot: the app hides its screen from capture, or the capture failed.)"
          else -> ""
        }
        val arrived = device.newPhotos(started)
        if (arrived.toSet() != photos) {
          photos = arrived.toSet()
          if (arrived.isNotEmpty()) note += Slideshow.arrivals(arrived)
        }
        if (shown >= 0) history[shown] = Msgs.user(stub)
        shown = history.size
        stub = note + obs.text.substringBefore('\n') + "\n(shortened)\n" + TagFence.close("screen", code)
        val slow = if (!hidden && PageCheck.loading(obs)) "\n(This page still shows that it is loading. Wait before you answer from it.)" else ""
        if (!hidden) answer.saw(obs)
        if (!hidden && (PageCheck.patience(obs) == 0L || PageCheck.steady(obs) in settled)) onPage(obs)
        history += Msgs.user(note + obs.text + withheld + slow, shot)
        note = ""

        val asked = now()
        val turn = provider.step(history, Tools.specs(images, hidden))
        modelMs = now() - asked
        actMs = 0
        history += turn.raw
        guard.addUsage(turn.usage, turn.hubModel)
        guard.countStep()
        val first = turn.toolCalls.firstOrNull()
        if (first == null) {
          history += Msgs.user("Answer with one tool call. Call finish when the task is done or can't be done.")
          step(obs, "No tool call", "none", "asked for one tool call")
          continue
        }
        val call = Tools.parse(first)
        repeats = if (last == obs.text to call) repeats + 1 else 1
        last = obs.text to call
        if (repeats >= 5) return end(RunStatus.FAILED, "Deputy got stuck: the same step changed nothing five times.")
        cycle.addLast(obs.text to call)
        if (cycle.size > 2 * CYCLES) cycle.removeFirst()
        // Two screens, one step on each, three times over (A, B, A, B, A, B): the steps undo each other.
        if (cycle.size == 2 * CYCLES && cycle[0] != cycle[1] && cycle.withIndex().all { (i, s) -> s == cycle[i % 2] }) {
          return end(RunStatus.FAILED, "Deputy was going back and forth and stopped.")
        }

        val result = when (call) {
          is Call.Finish -> {
            unsure = null
            // At a limit there is no turn left to look again, so the answer goes out as it is.
            val hold = if (call.done && !hidden && guard.tripped() == null) answer.hold(call, filledIn(obs)) else null
            if (hold == null) return end(if (call.done) RunStatus.DONE else RunStatus.FAILED, if (call.done) answer.told(call) else call.summary)
            unsure = call.summary
            hold.also { step(obs, "Check the answer", "none", "Looked again before answering.") }
          }
          is Call.Invalid -> call.error.also { step(obs, first.name, "none", it) }
          Call.ReadScreen -> if (hidden) readStart(obs, turn.text) ?: return declined() else "This screen is already shown to you.".also { step(obs, "Read the screen", "none", it) }
          Call.Info -> device.info().also { step(obs, "Phone info", "allow", it) }
          is Call.FindContact -> when (val v = policy.lookup(device.resolveContacts())) {
            is Verdict.Deny -> "denied: ${v.reason}".also { step(obs, FIND_CONTACT, "deny", it) }
            // The model gets the names and numbers; the run log only how many matched (rule: no contacts in the log).
            else -> device.contacts(call.name).also { step(obs, FIND_CONTACT, "allow", contactsFound(it, call.name)) }
          }
          is Call.AddEvent -> addEvent(obs, call.event) ?: return declined()
          is Call.Ask -> {
            val gate = gates.open(runId, GateKind.QUESTION, obs.app, call.question, options = call.options)
            emit(RunEvent.GateOpened(gate))
            val what = "Ask the owner: ${call.question}"
            step(obs, what, "question", WAITING)
            val answer = gates.await(gate) ?: return end(RunStatus.FAILED, "The owner didn't answer within five minutes.")
            backTo(obs.context.pkg) // else the next turn sends Deputy Home and the app is lost (bank runs, 0.2.1 phone test)
            "The owner answered: ${answer.text.orEmpty()}".also { step(obs, what, "question", it) }
          }
          is Call.OpenApp -> {
            val matches = device.resolveApp(call.name)
            when (val pkg = pickApp(call.name, matches)) {
              null -> appChoices(call.name, matches).also { step(obs, "Open ${call.name}", "none", it) }
              else -> act(obs, Action.OpenApp(pkg), false, turn.text) ?: return declined()
            }
          }
          is Call.Act -> if (hidden && StartScreen.needsScreen(call.action, obs.context.pkg)) {
            StartScreen.NOT_RUN.also { step(obs, describe(call.action, null), "none", it) }
          } else {
            if (call.action == Action.Look) look = true
            if (call.action == Action.Press(Button.RECENTS)) recents = true
            act(obs, call.action, call.irreversible, turn.text)?.also {
              val link = (call.action as? Action.OpenLink)?.url
              if (verdict != "deny" && !undone(it)) answer.did(link?.let(device::resolveLink) ?: obs.context.pkg, link ?: targetOf(obs, call.action)?.label)
            } ?: return declined()
          }
        }
        history += Msgs.tool(first.id, if (repeats >= 3) "$result That did nothing. Try something else." else result)
        var ran = call is Call.Act && verdict == "allow" && !undone(result)
        val calls = mutableSetOf(first.name to first.args)
        for ((i, extra) in turn.toolCalls.drop(1).withIndex()) {
          val r = when {
            !ran -> "not run: an earlier step in this reply didn't run. Look at the new screen."
            i >= MAX_BATCH - 1 -> "not run: at most $MAX_BATCH steps run from one reply."
            !calls.add(extra.name to extra.args) -> "not run: the same step twice in one reply."
            guard.tripped() != null -> "not run: a limit was reached."
            else -> batched(obs, extra)
          }
          ran = ran && verdict == "allow" && !undone(r)
          history += Msgs.tool(extra.id, r)
        }
      }
    } catch (e: CancellationException) {
      end(RunStatus.STOPPED, "Stopped by the owner.")
      throw e
    } catch (e: ProviderError) {
      return end(RunStatus.FAILED, e.message)
    } catch (e: Exception) {
      return end(RunStatus.FAILED, "Deputy hit an error and stopped: ${e.message}")
    }
  }

  private data class Page(val front: String, val obs: Observation?, val hidden: Boolean)

  private fun build(front: String) = observer.build(front, code, start::hides) { device.read().also(start::look) }

  private suspend fun readOnce(): Page {
    val front = device.foregroundPkg()
    val read = build(front)
    val hidden = start.hides(read?.context?.pkg ?: front)
    return Page(front, if (hidden) read?.unseen(code) else read, hidden)
  }

  /** The app in front once its page has filled in: PageCheck says how long a page must stay the same, within a limit per page and per run. */
  private suspend fun readPage(answer: AnswerCheck): Page {
    var page = readOnce()
    var still = 0L
    var spent = 0L
    while (spent < PageCheck.PAGE_MS) {
      val seen = page.obs?.takeIf { !page.hidden && PageCheck.steady(it) !in settled } ?: break
      // The broker app's pages keep a wait of their own: the totals are only read off one that stood still.
      if (waited >= PageCheck.RUN_MS && (seen.context.pkg != DefaultTrust.BROKER || spent >= PageCheck.STILL_MS)) break
      if (still >= maxOf(PageCheck.patience(seen), if (answer.sorting) PageCheck.STILL_MS else 0)) break
      delay(PageCheck.STEP_MS)
      spent += PageCheck.STEP_MS
      waited += PageCheck.STEP_MS
      still += PageCheck.STEP_MS
      page = readOnce()
      if (page.obs?.let(PageCheck::steady) != PageCheck.steady(seen)) {
        still = 0
        answer.sorting = false
      }
    }
    answer.sorting = false
    if (still >= PageCheck.STILL_MS) page.obs?.let { settled += PageCheck.steady(it) }
    return page
  }

  /** Whether a page that showed a zero, nothing or a spinner has changed since the model read it. */
  private suspend fun filledIn(obs: Observation): Boolean {
    if (PageCheck.patience(obs) == 0L) return false
    val now = build(device.foregroundPkg())
    return now != null && now.context.pkg == obs.context.pkg && PageCheck.steady(now) != PageCheck.steady(obs)
  }

  /**
   * A further call in the same reply, aimed at the screen the model saw. It runs only if its element is still there,
   * unchanged, on a fresh read, and the policy allows it outright: anything that needs the owner gets its own turn.
   */
  private suspend fun batched(seen: Observation, tc: ToolCall): String {
    val call = Tools.parse(tc)
    val action = (call as? Call.Act)?.action
    val index = when (action) {
      is Action.Tap -> action.index
      is Action.LongPress -> action.index
      is Action.TypeText -> action.index
      else -> return "not run: only taps and typing on the screen you saw can follow another step in the same reply."
    }
    val old = seen.nodes[index] ?: return "not run: element $index isn't on that screen."
    val now = build(device.foregroundPkg())
    val moved = now?.nodes?.entries?.firstOrNull { it.value == old }?.key?.let { j ->
      when (action) {
        is Action.Tap -> action.copy(index = j)
        is Action.LongPress -> action.copy(index = j)
        is Action.TypeText -> action.copy(index = j)
        else -> null
      }
    }
    if (now == null || moved == null) return "not run: the screen changed after the previous step. Look at the new screen."
    val target = targetOf(now, moved)
    val what = describe(moved, target)
    return when (val v = judge(now, moved, target, call.irreversible)) {
      Verdict.Allow -> press(now, moved, target, call.irreversible, v).also { step(now, what, "allow", it) }
      is Verdict.Deny -> "denied: ${v.reason}".also { step(now, what, "deny", it) }
      is Verdict.Confirm -> "not run: this step needs the owner's approval, so it gets its own turn. Call it again on the new screen."
    }
  }

  private suspend fun act(obs: Observation, requested: Action, flag: Boolean, reason: String?): String? {
    val action = when (requested) {
      is Action.TapAt -> {
        val scale = (obs.viewport.right - obs.viewport.left).toDouble() / SHOT_WIDTH
        Action.TapAt(obs.viewport.left + (requested.x * scale).toInt(), obs.viewport.top + (requested.y * scale).toInt())
      }
      is Action.OpenLink -> requested.copy(handler = device.resolveLink(requested.url))
      is Action.Scroll -> (targetOf(obs, requested)?.pkg ?: obs.context.pkg).let { pkg ->
        requested.copy(exact = DefaultTrust.brokers(pkg, obs.context.apps) || requested.direction.sideways && policy.looksOnly(pkg, obs.context))
      }
      is Action.SetAlarm -> requested.copy(handler = device.resolveClock())
      is Action.SetTimer -> requested.copy(handler = device.resolveClock())
      is Action.MakeVideo -> requested.copy(handler = device.resolveGallery())
      else -> requested
    }
    val target = targetOf(obs, action)
    val what = describe(action, target)
    return when (val v = judge(obs, action, target, flag)) {
      Verdict.Allow -> {
        val from = now()
        val result = press(obs, action, target, flag, v).let { if (it.startsWith(STALE)) moved(obs, action, target, flag) ?: it else it }
        // A cold start can leave the launcher in front past the settle, and the model then taps the app's icon (Alfa, 0.2.1).
        if (action is Action.OpenApp) for (i in 1..15) if (device.foregroundPkg().let { it == action.pkg || it !in setOf(obs.context.pkg, "") }) break else delay(300)
        actMs = now() - from // both attempts, when the element had moved
        launched(action, result)
        result.also { step(obs, what, "allow", it) }
      }
      is Verdict.Deny -> "denied: ${v.reason}".also { step(obs, what, "deny", it) }
      is Verdict.Confirm -> {
        val draft = draft(obs, action)
        val gate = gates.open(runId, GateKind.CONFIRM, obs.app, v.action, v.target, draft, reason)
        emit(RunEvent.GateOpened(gate))
        step(obs, what, "confirm", WAITING)
        if (gates.await(gate)?.approved != true) {
          step(obs, what, "confirm", "declined")
          return null
        }
        // Rule 5: an approval covers the screen and message the owner was shown; if either changed while they decided, nothing runs.
        val front = backTo(obs.context.pkg)
        val now = build(front)?.takeIf { it.context.pkg == obs.context.pkg }
        val fresh = when {
          now == null -> null
          targetOf(now, action) == target -> target
          action is Action.TapAt -> null // a point can't follow its element
          else -> target?.let { DeviceRules.relocate(now.all, it) }
        }
        val lost = now != null && fresh == null && (target ?: targetOf(now, action)) != null
        if (now == null || lost || draft(now, action) != draft) {
          return "stale_screen: the screen changed while the owner decided, so nothing was done. Look again.".also { step(obs, what, "confirm", it) }
        }
        press(now, action, fresh, flag, v).also {
          launched(action, it)
          step(obs, what, "confirm", it)
        }
      }
    }
  }

  /** One step and one approval for the whole event: the owner sees exactly what is written, and nothing is written before the yes. Null when they said no. */
  private suspend fun addEvent(screen: Observation, ask: EventAsk): String? {
    val obs = screen.copy(app = "Calendar")
    val what = "Add an event \"${ask.title}\""
    val said = { verdict: String, result: String -> result.also { step(obs, what, verdict, it) } }
    policy.refuseEvent(calendar?.apps().orEmpty())?.let { return said("deny", "denied: ${it.reason}") }
    val book = calendar ?: return said("deny", "denied: no calendar")
    val here = zone()
    val event = try {
      ask.plan(here, now())
    } catch (e: IllegalArgumentException) {
      return said("none", "Nothing was added. ${e.message}")
    }
    val calendars = book.writable() ?: return said("none", NO_CALENDAR_ACCESS)
    val into = CalendarRef.pick(calendars, ask.calendar) ?: return said(
      "none",
      if (calendars.isEmpty()) "Nothing was added: this phone has no calendar that takes new events. The owner can add an account in the calendar app."
      else "Nothing was added: no calendar has that name. Leave calendar out to use the main one, or ask the owner.",
    )
    val busy = if (event.allDay) emptyList() else book.during(event.begin, event.end)
    // No model text here: every line the owner approves comes from the event itself.
    val gate = gates.open(runId, GateKind.CONFIRM, obs.app, "Add an event", ask.title, details = event.details(here, into, busy))
    emit(RunEvent.GateOpened(gate))
    step(obs, what, "confirm", WAITING)
    if (gates.await(gate)?.approved != true) {
      step(obs, what, "confirm", "declined")
      return null
    }
    currentCoroutineContext().ensureActive()
    val added = book.add(event, into)
    backTo(screen.context.pkg)
    return said("confirm", if (added) "Added to the calendar: ${ask.title}, ${event.words(here)}. It has no reminder." else "The calendar didn't keep the event, so nothing was added.")
  }

  /** Only a launch that worked, of an app the phone named, can end the hiding; StartScreen then waits for that app to be in front. */
  private fun launched(a: Action, result: String) {
    if (!result.startsWith(StartScreen.OPENED)) return
    when (a) {
      is Action.OpenApp -> start.launched(setOf(a.pkg))
      is Action.OpenLink -> start.launched(setOfNotNull(a.handler))
      is Action.OpenSettings -> start.launched(Policy.SETTINGS)
      else -> Unit
    }
  }

  /** read_screen: the owner's yes covers the app that was in front when Deputy asked, and nothing of it is sent before that. Null when they said no. */
  private suspend fun readStart(obs: Observation, reason: String?): String? {
    val what = "Read the screen that is open"
    val gate = gates.open(runId, GateKind.CONFIRM, obs.app, what, reason = reason)
    emit(RunEvent.GateOpened(gate))
    step(obs, what, "confirm", WAITING)
    if (gates.await(gate)?.approved != true) {
      step(obs, what, "confirm", "declined")
      return null
    }
    val same = backTo(obs.context.pkg) == obs.context.pkg
    if (same) start.allow(obs.context.pkg)
    return (if (same) "The owner said yes. The screen comes next." else "stale_screen: another app came to the front while the owner decided, so nothing was read.")
      .also { step(obs, what, "confirm", it) }
  }

  /**
   * The element moved while the model thought (an animation, a new message): act on it where it is now, if it is the only
   * node equal to it in all but place and the policy still allows it outright. Saves a model call (0.2.1 phone test).
   */
  private suspend fun moved(obs: Observation, action: Action, target: NodeRef?, flag: Boolean): String? {
    if (target == null || action is Action.TapAt) return null
    // Same app and page: a wizard's next page can have the same "Continue" somewhere else.
    val now = build(device.foregroundPkg())
      ?.takeIf { it.context.pkg == obs.context.pkg && it.context.title == obs.context.title } ?: return null
    val fresh = DeviceRules.relocate(now.all, target) ?: return null
    return if (judge(now, action, fresh, flag) == Verdict.Allow) press(now, action, fresh, flag, Verdict.Allow) else null
  }

  /**
   * Carries out a step that was [cleared]. A tap or a long press is judged once more right before it, by what the element holds at this moment: a row keeps
   * its place and has no words of its own, so "Mute" can have become "Delete" while the model thought. It only goes on under the same verdict, which for a
   * step the owner approved holds the label they were shown. An element that takes no click by itself gets a finger, once what that could hit is judged too.
   */
  private suspend fun press(obs: Observation, action: Action, target: NodeRef?, flag: Boolean, cleared: Verdict): String {
    if (action !is Action.Tap && action !is Action.TapAt && action !is Action.LongPress) return perform(action, target)
    val renewed = target?.let { t -> device.fresh(t)?.let { observer.renew(obs, t, it) } }
    // One that can't be clicked gets the finger at once.
    if (action is Action.Tap && !action.finger && renewed?.second?.clickable == false) return press(obs, action.copy(finger = true), target, flag, cleared)
    val verdict = if (action is Action.Tap && !action.finger) renewed?.let { (seen, element) -> judge(seen, action, element, flag) }
    // A finger hits whatever has come to lie there, so the whole screen is read again.
    else build(device.foregroundPkg())?.takeIf { it.context.pkg == obs.context.pkg }?.let { seen ->
      val there = if (action is Action.TapAt) targetOf(seen, action) else target?.let { DeviceRules.find(seen.all, it) }?.let(seen.all::get) ?: return@let null
      judge(seen, action, there, flag)
    }
    if (verdict != cleared) return "$STALE: what a tap there would press changed, or something else lies there too, so nothing was done. Look again, or tap another element by its index."
    val result = perform(action, target)
    return if (action is Action.Tap && result == DeviceRules.NO_CLICK) press(obs, action.copy(finger = true), target, flag, cleared) else result
  }

  /**
   * After a gate the owner may have answered in Deputy or the open shade, so press Back once and wait for `pkg`; with no
   * `pkg`, wait for whatever app Back reveals. Returns what is in front.
   */
  private suspend fun backTo(pkg: String?): String {
    var front = device.foregroundPkg()
    if (front != pkg && (front == policy.self || front == SYSTEM_UI)) {
      perform(Action.Press(Button.BACK), null)
      front = device.foregroundPkg()
    }
    // The app is only in front once Deputy's window or the shade has animated away, which can outlast the settle.
    for (i in 1..10) {
      if (front == pkg || front !in setOf(policy.self, SYSTEM_UI, "")) break
      delay(300)
      front = device.foregroundPkg()
    }
    return front
  }

  /** The message a gate shows: the text typing puts in the field, or else the last text box's content. */
  private fun draft(obs: Observation, action: Action) =
    if (action is Action.TypeText) action.text else obs.all.lastOrNull { it.visible && it.editable && !it.password && !it.text.isNullOrBlank() }?.text

  /** The policy's verdict on a step as this screen shows it. A finger that goes down can press anything that lies there, so the strictest verdict on all of it counts. */
  private fun judge(obs: Observation, action: Action, target: NodeRef?, flag: Boolean): Verdict {
    val one = { n: NodeRef? -> policy.check(action, n, obs.context, flag, obs.around(n, underFinger(obs, action, n))) }
    val finger = when {
      action is Action.TapAt -> obs.under(action.x, action.y)
      target != null && (action is Action.LongPress || action is Action.Tap && (action.finger || !target.clickable)) ->
        target.bounds.let { obs.under((it.left + it.right) / 2, (it.top + it.bottom) / 2) }
      else -> return one(target)
    }
    // A layer that doesn't say what it is (a map, a video) is judged under the name of what was meant, and asks for itself only when that has none either.
    // Not in a look-only app: there it may be the button that pays.
    val verdicts = (finger.map { n ->
      if (n.label != null || target?.label == null || policy.looksOnly(n.pkg, obs.context)) one(n)
      else policy.check(action, n.copy(childText = target.label), obs.context, flag, obs.around(n).copy(plain = obs.around(target).plain))
    } + one(target)).distinct()
    verdicts.firstOrNull { it is Verdict.Deny }?.let { return it }
    val asks = verdicts.filterIsInstance<Verdict.Confirm>()
    // The owner's yes covers whichever of them the finger presses, so they are told all.
    return if (asks.size < 2) asks.firstOrNull() ?: Verdict.Allow
    else Verdict.Confirm((asks.firstOrNull { it.target != null } ?: asks[0]).action, asks.joinToString(" or ") { it.target ?: "a spot with no label" })
  }

  /** What a finger drawn over the screen would start on, when it belongs to a read-only app; anywhere else it isn't looked up. */
  private fun underFinger(obs: Observation, action: Action, target: NodeRef?): NodeRef? = when (action) {
    is Action.Swipe -> DeviceRules.line(obs.viewport, action.direction)
    is Action.Scroll -> DeviceRules.scrollLine(target?.bounds ?: obs.viewport, action.direction)
    else -> null
  }?.let { (x, y) -> obs.hit(x, y) }?.let(obs.all::get)?.takeIf { policy.looksOnly(it.pkg, obs.context) }

  private fun targetOf(obs: Observation, action: Action): NodeRef? = when (action) {
    is Action.Tap -> action.index.takeIf { it in obs.nodes }?.let(obs::clickTarget)
    is Action.LongPress -> action.index.takeIf { it in obs.nodes }?.let(obs::clickTarget)
    is Action.TypeText -> obs.nodes[action.index]
    is Action.Scroll -> action.index?.let(obs.nodes::get)
    is Action.TapAt -> obs.hit(action.x, action.y)?.let(obs::clickTarget)
    else -> null
  }

  private suspend fun perform(action: Action, target: NodeRef?): String {
    currentCoroutineContext().ensureActive()
    val from = now()
    return device.perform(action, target).also {
      if (action is Action.MakeVideo && it.startsWith(Slideshow.SAVED)) made += it.removePrefix(Slideshow.SAVED).substringBefore(',')
      device.settle()
      actMs = now() - from
    }
  }

  private fun pickApp(name: String, matches: List<Pair<String, String>>): String? =
    matches.singleOrNull { it.first == name }?.first
      ?: matches.singleOrNull { it.second.equals(name, ignoreCase = true) }?.first
      ?: matches.singleOrNull()?.first

  private fun appChoices(name: String, matches: List<Pair<String, String>>) =
    if (matches.isEmpty()) "No installed app is called $name."
    else "Several apps match $name: ${matches.joinToString { "${it.second} (${it.first})" }}. Call open_app with the package name in brackets."

  private fun describe(a: Action, t: NodeRef?) = when (a) {
    is Action.OpenApp -> "Open ${a.pkg}"
    is Action.OpenLink -> "Open link ${a.url}"
    is Action.Press -> "Press ${a.button.name.lowercase()}"
    is Action.OpenSettings -> "Open ${a.page} settings"
    is Action.SetAlarm -> "Set an alarm for %02d:%02d".format(Locale.ROOT, a.hour, a.minute)
    is Action.SetTimer -> "Start a timer for " + if (a.seconds % 60 == 0) "${a.seconds / 60} min" else "${a.seconds} s"
    is Action.MakeVideo -> "Make a video from ${a.photos.size} photo" + if (a.photos.size == 1) "" else "s"
    // The run log names the element, never its whole text: a tapped message or article stays on the screen it came from.
    else -> a::class.simpleName.orEmpty() + t?.label?.let { " \"${if (it.length > LABEL_MAX) it.take(LABEL_MAX).trimEnd(Char::isHighSurrogate) + "…" else it}\"" }.orEmpty()
  }

  private fun step(obs: Observation, action: String, verdict: String, result: String) {
    this.verdict = verdict
    emit(RunEvent.Step(runId, guard.steps, obs.app, action, verdict, result, guard.costUsd, modelMs, actMs))
    actMs = 0 // a later step in the same reply that never runs mustn't show this one's time
  }

  /** One "Name: number" line per contact; any other answer names no contact, but may echo the name asked for. */
  private fun contactsFound(result: String, name: String): String {
    val n = result.lines().count { ':' in it }
    return when {
      n == 1 -> "Found 1 contact."
      n > 1 -> "Found $n contacts."
      name.isNotBlank() && result.contains(name, ignoreCase = true) -> "No contact found."
      else -> result
    }
  }

  /** The policy allowed the step, but the phone did nothing: the element had changed, or something lay in the way of the finger. */
  private fun undone(result: String) = result.startsWith(STALE) || result.startsWith("not run")

  private fun declined() = end(RunStatus.DECLINED, "The owner said no, so Deputy stopped before that step.")

  private fun end(status: RunStatus, summary: String?): RunResult {
    val told = if (status == RunStatus.DONE) summary else listOfNotNull(
      summary,
      made.takeIf { it.isNotEmpty() }?.let { "Before it stopped, Deputy saved ${it.joinToString()}." },
      unsure?.let { "The answer it was still checking: $it" },
    ).takeIf { it.isNotEmpty() }?.joinToString(" ")
    emit(RunEvent.Finished(runId, status, told, guard.costUsd))
    return RunResult(status, told)
  }

  companion object {
    const val MAX_BATCH = 5
    private const val CYCLES = 3
    private const val FIND_CONTACT = "Find a contact"
    private const val LABEL_MAX = 60
    const val SHOT_WIDTH = 720 // screenshots reach the model at this width, so tap_at uses these pixels
    private const val WAITING = "waiting for the owner"
    private const val STALE = "stale_screen"
    private const val NO_CALENDAR_ACCESS = "Nothing was added: Deputy may not use the calendar. The owner can allow it in the phone's Settings, under Apps, Deputy, Permissions, Calendar."
  }
}
