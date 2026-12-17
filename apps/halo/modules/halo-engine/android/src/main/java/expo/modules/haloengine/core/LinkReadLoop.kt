package expo.modules.haloengine.core

/** What one read asks for: only the shares a switch that is on needs. A share that is not read stays empty. */
object LinkReads {
  fun snapshot(l: SettingsLinks, query: (ReadShare) -> List<RawRow>): LinkSnapshot = LinkSnapshot(
    shield = if (l.shieldPulse) LinkShares.shield(query(LinkShares.SHIELD)) else null,
    tunnelSeenAt = if (l.shieldPulse) LinkShares.lastSeenAt(query(LinkShares.TUNNEL_HEALTH), "open-tunnel") else null,
    newDevices = if (l.shieldPulse) LinkShares.newDevices(query(LinkShares.NEW_DEVICES)) else emptyList(),
    home = if (l.briefing && l.briefingPrivate) LinkShares.home(query(LinkShares.WHO_IS_HOME)) else emptyList(),
    suggestions = if (l.readsWaiting) LinkShares.suggestions(query(LinkShares.SUGGESTIONS)) else emptyList(),
    deputy = if (l.readsWaiting) LinkShares.deputyWaiting(query(LinkShares.DEPUTY_WAITING)) else emptyList(),
    briefing = if (l.briefing) LinkShares.briefing(query(LinkShares.BRIEFING)) else emptyList(),
  )

  /** Only what the switches on now allow: a share whose switch is off holds nothing, even rows read while it was on. */
  fun keep(s: LinkSnapshot, l: SettingsLinks): LinkSnapshot = LinkSnapshot(
    shield = s.shield.takeIf { l.shieldPulse },
    tunnelSeenAt = s.tunnelSeenAt.takeIf { l.shieldPulse },
    newDevices = if (l.shieldPulse) s.newDevices else emptyList(),
    home = if (l.briefing && l.briefingPrivate) s.home else emptyList(),
    suggestions = if (l.readsWaiting) s.suggestions else emptyList(),
    deputy = if (l.readsWaiting) s.deputy else emptyList(),
    briefing = if (l.briefing) s.briefing else emptyList(),
  )
}

/**
 * The read side of Links without Android. `read` is what the posted re-read runs (on the main thread): it reads the shares
 * the switches need through `background` and brings the snapshot back through `main`. All switches off clears everything, a
 * switch turned off drops its share's rows at once, and a read that lands keeps only what the switches on at that moment allow
 * (a read in flight when the switches went off must not bring their rows back).
 */
class LinkReadLoop(
  private val links: () -> SettingsLinks,
  private val query: (ReadShare) -> List<RawRow>,
  private val background: (() -> Unit) -> Unit,
  private val main: (() -> Unit) -> Unit,
  postDelayed: (Long) -> Unit,
  remove: () -> Unit,
  private val clock: () -> Long,
  private val landed: (LinkSnapshot) -> Unit,
  private val cleared: () -> Unit,
) {
  private val gate = RereadGate()
  private val slot = RereadSlot(gate, postDelayed, remove, clock)

  @Volatile var snapshot = LinkSnapshot()
    private set

  fun ping() {
    if (links().any) slot.ping()
  }

  fun opened() {
    if (links().any) slot.opened()
  }

  fun stale() {
    if (links().any) slot.stale()
  }

  fun settingsChanged() {
    val l = links()
    if (!l.any) return clear()
    snapshot = LinkReads.keep(snapshot, l)
    slot.opened()
  }

  fun stop() = slot.cancel()

  fun read() {
    gate.onRead(clock())
    val l = links()
    if (!l.any) return clear()
    background {
      val s = LinkReads.snapshot(l, query)
      main {
        snapshot = LinkReads.keep(s, links())
        landed(snapshot)
      }
    }
  }

  private fun clear() {
    slot.cancel()
    snapshot = LinkSnapshot()
    cleared()
  }
}
