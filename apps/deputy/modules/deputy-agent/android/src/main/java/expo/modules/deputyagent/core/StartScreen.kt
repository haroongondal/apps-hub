package expo.modules.deputyagent.core

/**
 * P2: what the owner had open before a task stays on the phone. Until an app Deputy opened fills the screen, the model is shown only the
 * apps Deputy opened itself; every other window (split screen, behind a panel or a chooser) is left out and no picture is taken. After
 * that other apps are shown as the task leads to them, but the ones from before stay hidden for the whole run, so one Back shows nothing
 * of them. Unsure means hidden. `aboutStart`: the owner's own words are about the screen they have open, so nothing is hidden.
 */
class StartScreen(private val aboutStart: Boolean) {
  private val before = mutableSetOf<String>()
  private val opened = mutableSetOf<String>()
  private val allowed = mutableSetOf<String>()
  private var ended = false
  private var unnamed = false // a window at the start whose app Android didn't name
  private var under: String? = null // the last app in front that filled the screen: a panel or a dialog leaves it in view

  val pending get() = !aboutStart && !ended

  /** Whether a picture of the screen that was read last may be taken. */
  var picture = aboutStart
    private set

  /** Whether an app's text must stay unseen by the model. */
  fun hides(pkg: String) = !aboutStart && pkg !in opened && pkg !in allowed && (!ended || pkg in before)

  /**
   * Every screen that is read comes past here. Up to the first launch, whatever is on it was there before. Without knowing what that was
   * (the shade covered it), only opened apps are ever shown.
   * shortcut: a see-through page that fills the screen counts as filling it, and Android doesn't tell; its text is safe, a picture could
   * show what is behind. Revisit if an app Deputy opens starts with such a page.
   */
  fun look(s: Screen) {
    if (aboutStart) return
    if (opened.isEmpty()) {
      before += (s.windows.map { it.pkg } + s.pkg).filter { it != SYSTEM_UI && it.isNotEmpty() }
      unnamed = unnamed || s.windows.any { it.pkg.isEmpty() }
    }
    val full = s.windows.any { it.pkg == s.pkg && fills(it.bounds, s.viewport) }
    if (full) under = s.pkg
    val clean = s.windows.none { hides(it.pkg) }
    if (full && clean && s.pkg in opened && before.isNotEmpty() && !unnamed) ended = true
    picture = clean && under?.let { !hides(it) } == true
  }

  /** A launch that worked, of an app, a link or a Settings page. `pkgs` are the apps it brings forward; empty when the phone didn't say. */
  fun launched(pkgs: Set<String>) {
    opened += pkgs
  }

  /** The owner said yes to read_screen: that app only, and it ends nothing. */
  fun allow(pkg: String) {
    allowed += pkg
  }

  companion object {
    /** How the result of a launch that worked starts (`Device.perform`). */
    const val OPENED = "Opened "

    // A bar at the top or bottom (a camera cut-out, a letterboxed app) still counts; half a split screen doesn't.
    private fun fills(b: Bounds, view: Bounds) = b.left <= view.left && b.right >= view.right && (b.bottom - b.top) * 10 >= (view.bottom - view.top) * 9

    const val NOTE = "\nThis screen isn't shown to you, because Deputy didn't open it for this task. Open the app the task needs with open_app, open_link, " +
      "open_chat or open_settings, wait if it is still opening, or use a tool that needs no screen. If the app you opened should be here by now, its lock or a permission prompt " +
      "may be in front: ask the owner with ask_user to unlock it or answer the prompt, then go on. If the owner's task is about the screen that is open now, call read_screen; the owner is asked first."
    const val NOT_RUN = "not run: the screen that is open isn't shown to you, so Deputy doesn't act on it. Open an app first, or call read_screen if the task is about that screen."

    private const val SHADE_NOTE = "\nThe notification shade or another system window is in front, and Deputy doesn't read it. Press back to close it, then open the app the task needs."

    fun note(front: String) = if (front == SYSTEM_UI) SHADE_NOTE else NOTE

    /** Steps on a screen the model can't see. Opening something, a direct tool and wait are fine, and Back over the shade only closes it. */
    fun needsScreen(a: Action, front: String) = !(front == SYSTEM_UI && a == Action.Press(Button.BACK)) && (a is Action.Tap || a is Action.TapAt || a is Action.LongPress || a is Action.TypeText || a is Action.Scroll ||
      a is Action.Swipe || a is Action.Press || a == Action.Look)

    // A task that opens an app, writes to someone or says "if the app is already open" names a screen it isn't about ("Send Ali: read this article").
    private val ELSEWHERE = Regex(
      "(?i)(?<!\\b(?:already|currently|have|is) )\\bopen(?:s|ing)?\\b|\\b(?:launch|start|go to|switch to|if|whether|when|once|unless|write|whatsapp|sms|kholo|khol do|likho)\\b|" +
        "\\b(?:tell|ask) (?!me\\b)|(?:^|[,.;:]\\s*|\\b(?:and|then|please|to)\\s+)(?:text|message|email|mail|call|ping)\\b|کھول|لکھ|افتح|اكتب",
    )

    // Clear words only: a wrong match would send a screen the task isn't about, and a miss costs the owner one tap (read_screen).
    private val THIS = listOf(
      Regex("(?i)\\b(this|the current) (screen|page|chat|conversation|article)\\b(?! (time|record|saver|lock))"),
      Regex("(?i)\\b(what's|what is|whats|shown|showing|displayed|text|see) on (my|the|this) screen\\b(?! (time|record|saver|lock))"),
      Regex("(?i)\\b(screen|page|chat|app|article) ((that is|that's|which is|is) )?(already|currently) open\\b"),
      Regex("(?i)\\b(page|chat|app|article) i have open\\b"),
      Regex("(?i)\\b(yeh|ye|iss) (screen|page|chat)\\b"),
      Regex("اس (اسکرین|سکرین|صفحے|پیج|چیٹ)"),
      Regex("هذه (الشاشة|الصفحة|المحادثة)"),
    )

    /**
     * True when the owner typed or spoke a task about the screen they have open. A repeating task, a task another app proposed and shared
     * text never count: there "this" is something else, or nobody is looking at the screen.
     */
    fun asked(task: String, trigger: String, untrusted: List<String>) = trigger == "on_demand" && untrusted.isEmpty() && THIS.any { it.containsMatchIn(task) } &&
      !ELSEWHERE.containsMatchIn(task) && VerbMatcher.match(task) == null // send, reply, post, share … in every language the gate knows
  }
}
