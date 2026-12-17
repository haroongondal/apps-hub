package expo.modules.notchisland.core

/** lockedSender and lockedLine are what the lock screen may show: the public version of a private message; lockedSender is null without one. */
data class MessageSnapshot(
  val key: String,
  val pkg: String,
  val sender: String,
  val line: String,
  val postedAt: Long,
  val lockedSender: String? = sender,
  val lockedLine: String = line,
)

/** What the row's lock check does: keep showing, empty the row (locked, no public version), or stop checking (the peek is over). */
enum class PeekWatch { SHOW, EMPTY, STOP }

data class MessagePeekSettings(val on: Boolean = false, val apps: List<String> = emptyList())

object MessagePeek {
  const val SHOW_MS = 8_000L
  const val MAX_CHARS = 60
  const val MAX_APPS = 20
  val PACKAGE = Regex("^[a-zA-Z0-9_.]{1,150}$")
  // Other people's text: control, direction and invisible characters go, the same set as Halo's LinkShares.clean.
  private val CONTROL = Regex("[\\p{Cc}\\u061C\\u200B-\\u200F\\u202A-\\u202E\\u2060-\\u2064\\u2066-\\u2069\\u2028\\u2029\\uFEFF]")

  // Messaging apps that may post a message without CATEGORY_MESSAGE ("msg").
  val MESSAGING_PACKAGES = setOf(
    "com.whatsapp", "com.whatsapp.w4b",
    "org.telegram.messenger", "org.telegram.messenger.web", "org.thunderdog.challegram",
    "com.google.android.apps.messaging", "com.android.mms", "com.android.messaging", "com.samsung.android.messaging",
  )

  fun qualifies(pkg: String, ongoing: Boolean, category: String?, groupSummary: Boolean, settings: MessagePeekSettings): Boolean =
    settings.on && pkg in settings.apps && !ongoing && !groupSummary &&
      (category == "msg" || (category == null && pkg in MESSAGING_PACKAGES))

  fun line(text: CharSequence?): String {
    val flat = text?.toString().orEmpty().replace(CONTROL, " ").replace(Regex("\\s+"), " ").trim()
    if (flat.length <= MAX_CHARS) return flat
    var end = MAX_CHARS - 1
    if (Character.isHighSurrogate(flat[end - 1])) end--
    return flat.substring(0, end).trimEnd() + "…"
  }

  /** publicTitle and publicText are the lock screen's version (a private message's public version); a null publicTitle means none. */
  fun snapshot(
    key: String, pkg: String, title: CharSequence?, text: CharSequence?, postedAt: Long,
    publicTitle: CharSequence? = title, publicText: CharSequence? = text,
  ): MessageSnapshot? {
    val sender = line(title).ifEmpty { return null }
    val lockedSender = line(publicTitle).ifEmpty { null }
    return MessageSnapshot(key, pkg, sender, line(text), postedAt, lockedSender, if (lockedSender == null) "" else line(publicText))
  }

  /** The peek for the lock state now: unlocked shows it all; locked or unknown (null) shows only the public version, and nothing without one. */
  fun forLock(m: MessageSnapshot?, locked: Boolean?): MessageSnapshot? = when {
    m == null -> null
    locked == false -> m
    else -> m.lockedSender?.let { m.copy(sender = it, line = m.lockedLine) }
  }

  fun watch(m: MessageSnapshot?, locked: Boolean?, now: Long): PeekWatch = when {
    m == null || m.postedAt + SHOW_MS <= now -> PeekWatch.STOP
    forLock(m, locked) == null -> PeekWatch.EMPTY
    else -> PeekWatch.SHOW
  }

  // A re-post that says the same thing keeps the first snapshot, so it does not peek again; one whose lock-screen version changed replaces it.
  fun next(current: MessageSnapshot?, incoming: MessageSnapshot): MessageSnapshot = when {
    current == null -> incoming
    current.key == incoming.key && current.sender == incoming.sender && current.line == incoming.line &&
      current.lockedSender == incoming.lockedSender && current.lockedLine == incoming.lockedLine -> current
    incoming.postedAt >= current.postedAt -> incoming
    else -> current
  }

  fun remainingMs(m: MessageSnapshot?, settings: MessagePeekSettings, now: Long, seenUntil: Long, callActive: Boolean): Long =
    if (m == null || callActive || !settings.on || m.pkg !in settings.apps || m.postedAt <= seenUntil) 0
    else (m.postedAt + SHOW_MS - now).coerceIn(0, SHOW_MS)
}
