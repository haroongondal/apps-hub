package expo.modules.haloengine.core

import expo.modules.haloengine.applink.SiblingPackages

/**
 * What Halo's own last read of a share found (ux-audit A1): whether the other app was there and answered, and how many rows
 * it gave. In memory only, never written, never sent. NOT_INSTALLED is AppLinkTarget.trustedProvider saying no (not
 * installed, or not our signed sibling); NO_ANSWER is a refused query, a timeout or no cursor; ANSWERED is a cursor, even an
 * empty one (an off switch in the other app usually answers with no rows).
 */
enum class Reach(val id: String) { NOT_INSTALLED("not_installed"), NO_ANSWER("no_answer"), ANSWERED("answered") }

data class ShareResult(val reach: Reach, val rows: List<RawRow>)

/**
 * One line of the Links screen, per source a switch reads. `count` is a number Halo builds itself from the rows it kept (never
 * text); `alert` is only for TunnelWall (an untrusted network now). `reach` is null until a read has landed since the app
 * opened. `hiddenPrivate` is only for Inflow's briefing: private lines arrived but are not counted because 'Show private
 * briefing lines' is off. It is a flag for the in-app Links screen only, never a number and never on the lock screen.
 */
data class SourceStatus(val id: String, val reach: Reach?, val count: Int, val alert: Boolean = false, val hiddenPrivate: Boolean = false)

data class LinkStatusReport(val readAt: Long?, val sources: List<SourceStatus>)

/**
 * Collects each share's Reach during one read (on the reader thread) and publishes them with the read's time when the read
 * lands (on the main thread), so the screen never sees half a read. `clear` forgets everything (all switches off).
 */
class LinkReadLog {
  private val pending = HashMap<String, Reach>()
  @Volatile private var published: Map<String, Reach> = emptyMap()
  @Volatile var readAt: Long? = null
    private set

  @Synchronized fun record(share: String, reach: Reach) {
    pending[share] = reach
  }

  @Synchronized fun landed(now: Long) {
    published = HashMap(pending)
    pending.clear()
    readAt = now
  }

  @Synchronized fun clear() {
    pending.clear()
    published = emptyMap()
    readAt = null
  }

  fun reach(share: String): Reach? = published[share]
}

object LinkStatus {
  const val INFLOW_WAITING = "inflow_waiting"
  const val DEPUTY_WAITING = "deputy_waiting"
  const val INFLOW_BRIEFING = "inflow_briefing"
  const val TUNNELWALL_SHIELD = "tunnelwall_shield"
  const val HOMENET_DEVICES = "homenet_devices"

  /** The apps the Links screen may open, by Halo's own table: only the four whose shares Halo reads (ShareOwners). */
  val SIBLINGS: Map<String, String> = mapOf(
    "inflow" to SiblingPackages.INFLOW,
    "deputy" to SiblingPackages.DEPUTY,
    "tunnelwall" to SiblingPackages.TUNNELWALL,
    "homenet" to SiblingPackages.HOMENET,
  )

  /** Which share a reader asked, and its outcome. A share with no owner or a refused trust check is never queried. */
  fun read(share: ReadShare, trusted: (authority: String, owner: String) -> Boolean, query: (ReadShare) -> List<RawRow>?): ShareResult {
    val owner = ShareOwners.OWNER[share.authority] ?: return ShareResult(Reach.NOT_INSTALLED, emptyList())
    if (!trusted(share.authority, owner)) return ShareResult(Reach.NOT_INSTALLED, emptyList())
    val rows = query(share) ?: return ShareResult(Reach.NO_ANSWER, emptyList())
    return ShareResult(Reach.ANSWERED, rows)
  }

  /**
   * The sources the switches on now read, each with the count Halo shows for it. Counts are what Halo itself uses: waiting items
   * as the pulse and bubble count them, Inflow's briefing lines Halo shows (no who-is-home line, private lines only with
   * their switch), HomeNet's new devices that are not
   * acknowledged and from the last day. A source whose switch is off is left out, so nothing read under an old switch shows.
   */
  fun report(s: LinkSnapshot, links: SettingsLinks, log: LinkReadLog, now: Long): LinkStatusReport {
    val sources = buildList {
      if (links.shieldPulse) {
        val shieldOn = s.shield?.on == true
        add(SourceStatus(TUNNELWALL_SHIELD, log.reach(LinkShares.SHIELD.name), if (shieldOn) 1 else 0, alert = shieldOn && untrustedNow(s, now)))
        add(SourceStatus(HOMENET_DEVICES, log.reach(LinkShares.NEW_DEVICES.name), s.newDevices.count { !it.acknowledged && recent(it.firstSeenAt, now) }))
      }
      if (links.readsWaiting) {
        val items = LinkSurfaces.waiting(s, now)
        add(SourceStatus(INFLOW_WAITING, log.reach(LinkShares.SUGGESTIONS.name), items.count { it.from == WaitingFrom.INFLOW }))
        add(SourceStatus(DEPUTY_WAITING, log.reach(LinkShares.DEPUTY_WAITING.name), items.count { it.from == WaitingFrom.DEPUTY }))
      }
      if (links.briefing) {
        // Private lines (medicine, steps) count only with 'Show private briefing lines', as the preview shows them.
        val shown = s.briefing.count { it.kind != LinkSurfaces.HOME_KIND && (!it.personal || links.briefingPrivate) }
        // Without this flag a briefing of private lines only read as "no briefing yet" and sent the owner to Inflow.
        // Inflow's home line never shows in Halo (as `shown` and LinkSurfaces drop it), so it never counts as hidden.
        val hidden = !links.briefingPrivate && s.briefing.any { it.personal && it.kind != LinkSurfaces.HOME_KIND }
        add(SourceStatus(INFLOW_BRIEFING, log.reach(LinkShares.BRIEFING.name), shown, hiddenPrivate = hidden))
      }
    }
    return LinkStatusReport(log.readAt, sources)
  }

  private fun recent(at: Long, now: Long) = at <= now + LinkSurfaces.SKEW_MS && now - at <= LinkSurfaces.NEW_DEVICE_MS

  // The same freshness shieldAlert uses for the untrusted part, without HomeNet's devices (they have their own line).
  private fun untrustedNow(s: LinkSnapshot, now: Long): Boolean =
    LinkSurfaces.shieldAlert(s.copy(newDevices = emptyList()), now)

  /** What crosses the bridge to the Links screen: ids, reach ids, counts, two flags and a time. No text from another app. */
  fun toBridge(r: LinkStatusReport): Map<String, Any?> = mapOf(
    "readAt" to r.readAt?.toDouble(),
    "sources" to r.sources.map { mapOf("id" to it.id, "reach" to it.reach?.id, "count" to it.count, "alert" to it.alert, "hiddenPrivate" to it.hiddenPrivate) },
  )
}
