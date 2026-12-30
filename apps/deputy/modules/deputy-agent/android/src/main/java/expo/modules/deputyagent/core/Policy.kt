package expo.modules.deputyagent.core

enum class TrustLevel { BLOCKED, READ_ONLY, STANDARD }

sealed interface Verdict {
  data object Allow : Verdict
  data class Confirm(val action: String, val target: String?) : Verdict
  data class Deny(val reason: String) : Verdict
}

/** The native gate: PRD safety rules 1–4 and 8 in SPEC §8.2's order, first match wins. */
class Policy(
  private val trust: (pkg: String) -> TrustLevel,
  private val allowedApps: Set<String>?,
  val self: String,
  /** Apps that open any https link (the phone's browsers), listed by the Android side. */
  private val browsers: Set<String> = emptySet(),
) {
  fun preObserve(pkg: String): Boolean = pkg != self && trust(pkg) != TrustLevel.BLOCKED

  fun check(action: Action, target: NodeRef?, screen: ScreenContext, modelFlag: Boolean, around: Around = Around()): Verdict {
    if (action is Action.TapAt && screen.unread.any { action.x in it.left..it.right && action.y in it.top..it.bottom }) {
      return Verdict.Deny("That point is on the keyboard or a system window, which Deputy doesn't read. Type with type_text, or press back to close it.")
    }
    if (action is Action.MakeVideo && action.handler == null) {
      return Verdict.Deny("Deputy couldn't tell which app keeps the photos, so it didn't read them.")
    }
    val pkg = when (action) {
      is Action.OpenApp -> action.pkg
      is Action.OpenLink -> action.handler
      // shortcut: judged as AOSP Settings, though HyperOS opens some pages (battery) in its security centre; resolve the handler if that matters.
      is Action.OpenSettings -> SETTINGS.first()
      is Action.SetAlarm -> action.handler
      is Action.SetTimer -> action.handler
      is Action.MakeVideo -> action.handler
      is Action.Press, is Action.Wait, Action.Look -> null
      else -> target?.pkg ?: around.finger?.pkg ?: screen.pkg
    }
    if (pkg == self || (pkg == screen.pkg && changesDeputysAccess(screen, target))) {
      return Verdict.Deny("Deputy can't act on its own app or on the settings that control its access.")
    }
    if (pkg != null && trust(pkg) == TrustLevel.BLOCKED) return Verdict.Deny("This app is blocked for Deputy.")
    if (pkg != null && allowedApps != null && pkg !in allowedApps) {
      return Verdict.Deny("This task may only use these apps: ${allowedApps.joinToString()}.")
    }
    if (action is Action.OpenLink) {
      if (allowedApps != null) return Verdict.Deny("This task may only use its listed apps, so it can't open links.")
      if (action.url.substringBefore(':').lowercase() !in SCHEMES) {
        return Verdict.Deny("Deputy only opens https, http, tel, sms, mailto, geo and whatsapp links.")
      }
      // Only open_chat's form: other whatsapp links (group invites, for one) act on a single tap.
      if (action.url.startsWith("whatsapp:", ignoreCase = true) && !action.url.startsWith("whatsapp://send?")) {
        return Verdict.Deny("Deputy only opens WhatsApp links that start a chat. Use open_chat.")
      }
    }
    if ((action is Action.Tap || action is Action.LongPress || action is Action.TypeText) && target == null) {
      return Verdict.Deny("That element isn't on the latest screen. Use an index from the latest screen.")
    }
    if (action is Action.TypeText && target?.password == true) return Verdict.Deny("Deputy never types into password fields.")
    // Eval: the model flagged Back, and on 0.2.1 plain typing in a chat, which gated them. A flag counts on any step that can
    // change something, swipes and scrolls included (a swipe can archive a mail); typing without Enter or a code sends nothing.
    val flag = modelFlag && action !is Action.Press && action !is Action.Wait && action != Action.Look &&
      action !is Action.OpenApp && action !is Action.OpenSettings && !(action is Action.TypeText && !action.pressEnter && !CODE.containsMatchIn(action.text))
    if (pkg != null && DefaultTrust.brokers(pkg, screen.apps)) return broker(action, target, flag, around)
    return if (pkg != null && looksOnly(pkg, screen)) readOnly(action, target, flag, around) else standard(action, target, screen, flag)
  }

  /**
   * The stock broker's app: Deputy opens it, scrolls its lists and taps [BROKER_PAGES] by their own whole name. Never a question, so no yes of the owner's
   * opens more: a share's row there is one tap area that holds the words Buy and Sell.
   */
  private fun broker(action: Action, target: NodeRef?, modelFlag: Boolean, around: Around): Verdict {
    val allowed = when (action) {
      is Action.OpenApp -> true
      is Action.Scroll -> target != null && readOnly(action, target, modelFlag, around) == Verdict.Allow
      is Action.Tap -> !modelFlag && target != null && isBrokerPage(target, around)
      else -> false
    }
    return if (allowed) Verdict.Allow else Verdict.Deny(BROKER_ONLY)
  }

  /** Read-only, by default (money apps) or set on the Apps screen, which promises that Deputy reads the app and changes nothing in it. */
  fun looksOnly(pkg: String, screen: ScreenContext) = DefaultTrust.brokers(pkg, screen.apps) || trust(pkg) == TrustLevel.READ_ONLY

  private fun readOnly(action: Action, target: NodeRef?, modelFlag: Boolean, around: Around): Verdict {
    val tap = action is Action.Tap || action is Action.TapAt
    // A switch or a slider changes a setting whatever its label says, and a finger sets a slider just by landing on it. A list that holds one still scrolls.
    if (around.inSetter || target?.checked != null || target?.adjusts == true || tap && around.holdsSetter) {
      return Verdict.Deny("That is a switch, a slider or a row that holds one, and $LOOK_ONLY")
    }
    // A finger drawn sideways can act on the row it starts on, and a scroll without a list is such a swipe.
    // A list's own sideways scroll can't (AgentLoop keeps it to that).
    if (action is Action.Swipe && action.direction.sideways && around.finger != null || action is Action.Scroll && action.direction.sideways && target == null) {
      return Verdict.Deny("Swiping sideways can act on a row, so Deputy doesn't in a read-only app. Tap a tab, or scroll a list sideways by its index.")
    }
    // A read-only browser still opens any site, an app's own link can act as soon as it opens, and the address carries what Deputy read: ask, as in a standard app.
    if (!modelFlag && action is Action.OpenLink && action.url.substringBefore(':').lowercase() in WEB) {
      return Verdict.Confirm("Open link", action.url)
    }
    val looks = action is Action.Scroll || action is Action.Swipe || action is Action.Press ||
      action is Action.Wait || action is Action.Look || action is Action.OpenApp || action is Action.OpenLink || action is Action.OpenSettings
    if (tap && target?.label != null && !named(target)) {
      return Verdict.Deny("That button has no name in words, only a symbol or a number, so Deputy can't tell what it does, and $LOOK_ONLY")
    }
    val safeTap = tap && target?.label != null && !VerbMatcher.isTrade(target) &&
      (around.plain && VerbMatcher.isPage(target) || VerbMatcher.match(target) == null && VerbMatcher.matchChange(target) == null)
    return if (!modelFlag && (looks || safeTap)) Verdict.Allow
    else Verdict.Deny(LOOK_ONLY.replaceFirstChar(Char::uppercase))
  }

  /** A name with a letter in it: not a tick, a plus, an icon font's glyph or a key of the app's own keypad ("2", "2 ABC"). */
  private fun named(n: NodeRef) = listOf(n.text, n.desc, n.childText).any { it != null && it.any(Char::isLetter) && !KEY.matches(it.trim()) }

  private fun standard(action: Action, target: NodeRef?, screen: ScreenContext, modelFlag: Boolean): Verdict {
    if (action is Action.OpenLink && action.url.substringBefore(':').lowercase() in WEB) return Verdict.Confirm("Open link", action.url)
    // A point with no labelled element (none at all, or an unlabelled root on a canvas or WebView) can be anything, a link included.
    if (action is Action.TapAt && target?.label == null) return Verdict.Confirm("Tap a spot with no label", null)
    val changes = action is Action.Tap || action is Action.TapAt || action is Action.LongPress || action is Action.TypeText
    val enter = action is Action.TypeText && action.pressEnter && !(isSearch(target) && plain(action.text))
    // Typing replaces the field, so dropping text already there asks first; a short placeholder like WhatsApp's "Message" doesn't.
    val erases = action is Action.TypeText && target?.text.orEmpty().let { it.length > PLACEHOLDER_MAX && !action.text.startsWith(it) }
    // Prompt injection: a page, or a link a message holds, can ask for what Deputy read elsewhere, such as a code.
    val web = (action is Action.TypeText && (target?.pkg ?: screen.pkg) in browsers) ||
      ((action is Action.Tap || action is Action.TapAt || action is Action.LongPress) && target != null && isLink(target, action is Action.TapAt))
    val risky = changes && (enter || erases || web || (target != null && VerbMatcher.match(target) != null) || isSensitive(screen))
    return if (modelFlag || risky) Verdict.Confirm(if (erases) "Replace the text" else name(action), target?.label) else Verdict.Allow
  }

  private fun name(action: Action) = when (action) {
    is Action.TypeText -> if (action.pressEnter) "Type and press Enter" else "Type"
    is Action.LongPress -> "Long-press"
    is Action.Tap, is Action.TapAt -> "Tap"
    is Action.MakeVideo -> "Make a video"
    else -> action::class.simpleName.orEmpty()
  }

  /** find_contact and other lookups read an app's data without its screen: the same trust and task limits as opening it. */
  fun lookup(pkg: String?): Verdict = when {
    pkg == null -> Verdict.Deny("Deputy couldn't tell which app keeps the contacts, so it didn't read them.")
    pkg == self || trust(pkg) == TrustLevel.BLOCKED -> Verdict.Deny("This app is blocked for Deputy.")
    allowedApps != null && pkg !in allowedApps -> Verdict.Deny("This task may only use these apps: ${allowedApps.joinToString()}.")
    else -> Verdict.Allow
  }

  /**
   * add_event writes to the calendar without showing its screen. Null means the owner is asked: it never runs unasked. Every calendar app
   * shows the same events, so one that is blocked or read-only stops it, whichever app would open.
   */
  fun refuseEvent(apps: List<String>): Verdict.Deny? = when {
    apps.isEmpty() -> Verdict.Deny("Deputy couldn't tell which app keeps the calendar, so it added nothing.")
    apps.any { it == self || trust(it) == TrustLevel.BLOCKED } -> Verdict.Deny("The calendar is blocked for Deputy.")
    allowedApps != null && apps.none { it in allowedApps } -> Verdict.Deny("This task may only use these apps: ${allowedApps.joinToString()}.")
    apps.any { trust(it) == TrustLevel.READ_ONLY } -> Verdict.Deny("The calendar is read-only for Deputy, so it can look but not add. To allow this, set the calendar app to standard on Deputy's Apps screen.")
    else -> null
  }

  // Enter in a search box runs a search. A browser's address bar is one too, so text that could be an address, or carry
  // a number, is still asked about: either could send what Deputy read to a site.
  private fun isSearch(n: NodeRef?) = listOf(n?.hint, n?.viewId, n?.desc).any { it != null && SEARCH.containsMatchIn(it) }

  private fun plain(text: String) = text.none { it in "./:@" } && !DIGITS.containsMatchIn(text)

  // A field showing an address, such as a browser's address bar, only takes focus when tapped.
  // childText skips clickable children, so its URL is preview text a click won't open; only a gesture can land on it.
  private fun isLink(n: NodeRef, gesture: Boolean) =
    !n.editable && listOf(n.text, n.desc, n.childText.takeIf { gesture }).any { it != null && URL.containsMatchIn(it) }

  private fun changesDeputysAccess(s: ScreenContext, target: NodeRef?) =
    ((s.pkg in SETTINGS || s.pkg in PERMISSION_DIALOGS) && s.showsSelf) ||
      (s.pkg in SETTINGS && listOf(s.title, target?.label).any { t -> SELF_PAGES.any { t.orEmpty().contains(it, ignoreCase = true) } })

  // The shade's notifications all belong to System UI, whatever app sent them, so any tap there is asked first.
  private fun isSensitive(s: ScreenContext) = s.pkg in PERMISSION_DIALOGS || s.pkg in INSTALLERS || s.pkg == SYSTEM_UI ||
    (s.pkg in SETTINGS && SECURITY_PAGES.any { s.title.orEmpty().contains(it, ignoreCase = true) })

  companion object {
    private const val PLACEHOLDER_MAX = 20
    private val KEY = Regex("[0-9*#]\\W{0,3}[A-Z]{3,4}")
    private const val LOOK_ONLY = "this app is read-only for Deputy, so it can look but taps nothing that changes, confirms or signs in. To close a message, press back; " +
      "if it stays, say so and finish. If the app needs a sign-in, ask the owner to do it with ask_user. To allow more, the owner sets the app to standard on Deputy's Apps screen."

    /** The only buttons Deputy presses in the broker app. Asked when the step is judged and again of the live element right before the press (DeviceRules.live). */
    fun isBrokerPage(n: NodeRef, around: Around) =
      n.clickable && n.checked == null && !around.inSetter && !around.holdsSetter && around.alone && !around.inMore &&
        listOfNotNull(n.text, n.desc).map(String::trim).filter(String::isNotEmpty).let { own -> own.isNotEmpty() && own.all { l -> BROKER_PAGES.any { it.equals(l, ignoreCase = true) } } }

    private val BROKER_PAGES = listOf("Account", "Holdings", "Holding", "Home", "Logs", "Trade Log")
    private val BROKER_ONLY = "Deputy only ever reads this app, and the owner can't approve more. It may tap a button with exactly one of these names and nothing else: " +
      "${BROKER_PAGES.joinToString()}. Scroll a list by its index to read more, and press back to go back. If the app needs a sign-in, ask the owner to do it with ask_user."
    private val SEARCH = Regex("(?i)(?<![a-z])search")
    private val DIGITS = Regex("\\d{5}")
    private val CODE = Regex("\\d{4}") // verification boxes often submit on the last digit
    // A scheme, www. or a bare host.tld/path: what a chat app turns into a tappable link.
    private val URL = Regex("(?i)\\b[a-z][a-z0-9+.-]*://|\\bwww\\.|\\b[a-z0-9-]+\\.[a-z]{2,}/")
    private val SCHEMES = setOf("https", "http", "tel", "sms", "smsto", "mailto", "geo", "whatsapp")
    private val WEB = setOf("https", "http")
    // shortcut: packages and titles cover AOSP and HyperOS as far as known; extend them from the S4 dumps.
    val SETTINGS = setOf("com.android.settings", "com.android.settings.intelligence", "com.miui.securitycenter")
    private val PERMISSION_DIALOGS = setOf("com.android.permissioncontroller", "com.google.android.permissioncontroller")
    private val INSTALLERS = setOf("com.android.packageinstaller", "com.google.android.packageinstaller", "com.miui.packageinstaller")
    private val SELF_PAGES = listOf("accessibility", "special app access", "special access")
    private val SECURITY_PAGES = listOf("security", "privacy", "password", "lock", "biometric", "fingerprint", "face", "permission", "device admin", "unknown apps", "encryption", "credential")
  }
}
