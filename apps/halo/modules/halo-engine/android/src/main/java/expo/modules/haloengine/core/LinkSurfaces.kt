package expo.modules.haloengine.core

data class LinkSnapshot(
  val shield: ShieldRow? = null,
  val tunnelSeenAt: Long? = null,
  val newDevices: List<NewDeviceRow> = emptyList(),
  val home: List<HomeRow> = emptyList(),
  val suggestions: List<SuggestionRow> = emptyList(),
  val deputy: List<DeputyWaitingRow> = emptyList(),
  val briefing: List<BriefingLine> = emptyList(),
)

enum class WaitingFrom(val pkg: String) { INFLOW("com.haroon.inflow"), DEPUTY("com.haroon.deputy") }

data class WaitingItem(val title: String, val from: WaitingFrom, val dueAt: Long?)

/** heads are Halo's own phrases; titles and lines are other apps' text and stay empty while the phone is locked. */
data class AodLinks(val waiting: String?, val waitingTitles: List<String>, val briefingHead: String?, val briefing: List<String>) {
  val empty: Boolean get() = waiting == null && briefingHead == null
}

/** head is Halo's own phrase; lines are other apps' text, for the Notch card while the phone is unlocked only. */
data class NotchCardLines(val head: String, val lines: List<String>)

object LinkSurfaces {
  const val SHIELD_FRESH_MS = 2 * 60 * 60_000L
  const val HOME_FRESH_MS = 2 * 60 * 60_000L
  const val NEW_DEVICE_MS = 24 * 60 * 60_000L
  const val SKEW_MS = 5 * 60_000L
  const val AOD_TITLES = 3
  const val AOD_BRIEFING = 4

  private fun fresh(at: Long?, now: Long, window: Long) = at != null && at <= now + SKEW_MS && now - at <= window

  // untrusted_now is only what TunnelWall last saw and goes stale when its process dies, so it counts only while its own time or TunnelWall's heartbeat is recent.
  fun shieldAlert(s: LinkSnapshot, now: Long): Boolean {
    val sh = s.shield ?: return false
    if (!sh.on) return false
    val untrusted = sh.untrustedNow && (fresh(sh.since, now, SHIELD_FRESH_MS) || fresh(s.tunnelSeenAt, now, SHIELD_FRESH_MS))
    return untrusted || s.newDevices.any { !it.acknowledged && fresh(it.firstSeenAt, now, NEW_DEVICE_MS) }
  }

  fun waiting(s: LinkSnapshot, now: Long): List<WaitingItem> {
    val inflow = s.suggestions
      .filter { it.state == "waiting" && it.expiresAt > now }
      .sortedWith(compareBy(nullsLast()) { it.dueAt })
      .map { WaitingItem(it.title, WaitingFrom.INFLOW, it.dueAt) }
    val deputy = s.deputy
      .filter { (it.state == "waiting_for_ok" && (it.dueAt == null || it.dueAt > now)) || it.state == "draft" }
      .map { WaitingItem(it.label, WaitingFrom.DEPUTY, it.dueAt) }
    return inflow + deputy
  }

  const val BRIEFING_HEAD = "Briefing"
  const val BRIEFING_READY = "Briefing ready"

  fun waitingPhrase(n: Int) = if (n == 1) "1 thing is waiting" else "$n things are waiting"

  // Inflow's who-is-home line names people ("Ali is home"); Halo never shows names, only its own count from HomeNet's rows.
  const val HOME_KIND = "home"

  // Fails closed: while locked only Halo's own phrases built from counts show, never a text column from another app.
  fun aod(s: LinkSnapshot, links: SettingsLinks, locked: Boolean, now: Long): AodLinks {
    val items = if (links.waitingAod) waiting(s, now) else emptyList()
    val waiting = items.size.takeIf { it > 0 }?.let(::waitingPhrase)
    val briefing = s.briefing.filter { it.kind != HOME_KIND }.sortedBy { it.lineId }
    val open = if (links.briefing) briefing.filter { !it.personal } else emptyList()
    if (locked) return AodLinks(waiting, emptyList(), if (open.isEmpty()) null else BRIEFING_READY, emptyList())
    val lines = if (!links.briefing) emptyList() else buildList {
      briefing.filter { !it.personal || links.briefingPrivate }.mapTo(this) { it.text }
      val home = s.home.count { it.present && fresh(it.lastSeenAt, now, HOME_FRESH_MS) }
      if (links.briefingPrivate && home > 0) add(if (home == 1) "1 person at home" else "$home people at home")
    }.distinct().take(AOD_BRIEFING)
    val titles = items.map { it.title }.distinct().take(AOD_TITLES)
    return AodLinks(waiting, titles, if (lines.isEmpty()) null else BRIEFING_HEAD, lines)
  }

  const val NOTCH_LINES = 3

  fun waitingShort(n: Int) = "$n waiting"

  /**
   * The Notch card row (I9): "2 waiting · Briefing" over up to 3 lines, waiting titles first. Null while locked, whatever the
   * switches say: the row never reaches the lock screen, not even as a count. Private briefing lines (medicine, steps, people
   * at home) stay in Halo's own preview, so the row reads the switches with briefingPrivate off. Each line is cleaned again
   * (control and direction characters out, at most 60 characters), as it is another app's text.
   */
  fun notchCard(s: LinkSnapshot, links: SettingsLinks, locked: Boolean, now: Long): NotchCardLines? {
    if (locked) return null
    val a = aod(s, links.copy(briefingPrivate = false), locked = false, now = now)
    val count = if (links.waitingAod) waiting(s, now).size else 0
    val head = listOfNotNull(count.takeIf { it > 0 }?.let(::waitingShort), a.briefingHead).joinToString(" · ")
    if (head.isEmpty()) return null
    val lines = (a.waitingTitles + a.briefing).mapNotNull(LinkShares::clean).distinct().take(NOTCH_LINES)
    return NotchCardLines(head, lines)
  }

  fun bubbleTarget(items: List<WaitingItem>): String? =
    (items.firstOrNull { it.from == WaitingFrom.INFLOW } ?: items.firstOrNull())?.from?.pkg
}
