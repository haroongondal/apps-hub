package expo.modules.haloengine.core

import kotlin.random.Random
import org.junit.Test

/**
 * Seeded state machine of Halo's links: the real LinkReadLoop (when and what to read, what to keep), ShareOwners (the trust
 * check before each query), LinkShares (row parsing), LinkSurfaces (the always-on rows, the Notch card) and LinkPulse, over
 * a fake main thread, a background reader that can lag, and four sibling apps whose providers come and go, refuse, time out
 * or serve hostile rows. The owner flips the six switches, locks and unlocks the phone, and time moves on.
 *
 * After every step: no provider is queried unless its owner passed the trust check and a switch that was on at the read
 * needs it; never two reads within a minute; a ping reads no sooner than 5 s after it; a refused, missing or timed-out share
 * counts as no data; what Halo holds is only what the switches on now allow (all off holds nothing); while locked the
 * always-on screen shows only Halo's own count phrases and the Notch card does not exist; unlocked, other apps' lines show
 * only under their switch, private ones only with 'Show private briefing lines', and no name of a person at home ever shows;
 * a pulse never shows in quiet hours and the red one at most every five minutes.
 */
class LinksStateMachineTest {
  private enum class Mode { SERVES, MISSING, UNTRUSTED, TIMES_OUT, EMPTY }

  private val owners = ShareOwners.OWNER.keys.toList()
  private val names = listOf("Ali", "Sara", "Bilal", "Hina", "Usman")
  private val countPhrase = Regex("^(1 thing is waiting|[0-9]+ things are waiting)$")

  private fun needs(l: SettingsLinks, share: ReadShare): Boolean = when (share) {
    LinkShares.SHIELD, LinkShares.TUNNEL_HEALTH, LinkShares.NEW_DEVICES -> l.shieldPulse
    LinkShares.WHO_IS_HOME -> l.briefing && l.briefingPrivate
    LinkShares.SUGGESTIONS, LinkShares.DEPUTY_WAITING -> l.readsWaiting
    LinkShares.BRIEFING -> l.briefing
    else -> false
  }

  private fun play(seed: Int) {
    val r = Random(seed)
    val trace = ArrayList<String>()
    fun fail(what: String): Nothing = throw AssertionError("seed $seed: $what\n  " + trace.takeLast(20).joinToString("\n  "))

    var now = 1_000_000L // the monotonic clock the loop uses
    var wall = 1_800_000_000_000L // the wall clock the surfaces use
    var links = SettingsLinks()
    var locked = r.nextBoolean()
    val mode = owners.associateWith { Mode.SERVES }.toMutableMap()
    val rows = HashMap<ReadShare, List<RawRow>>()
    val main = ArrayList<Pair<Long, () -> Unit>>() // (due, task); posts are due now
    var posted: (() -> Unit)? = null
    var postedAt: Long? = null
    val background = ArrayDeque<() -> Unit>()
    val reads = ArrayList<Long>()
    var readLinks = SettingsLinks()
    var requesting = ""
    // What each share the running read queried gave (false: refused, missing, timed out or empty).
    var served = HashMap<ReadShare, Boolean>()

    fun personRow(): RawRow = mapOf("person" to names[r.nextInt(names.size)], "present" to r.nextInt(2).toLong(), "last_seen_at" to wall - r.nextLong(4 * 3_600_000L))
    fun hostile(): String = if (r.nextInt(3) == 0) LinkFuzz.text(r, r.nextInt(90)) else "Line ${r.nextInt(1000)}"
    fun refill() {
      rows[LinkShares.SHIELD] = listOf(mapOf("on" to r.nextInt(2).toLong(), "untrusted_now" to r.nextInt(2).toLong(), "since" to wall - r.nextLong(3 * 3_600_000L)))
      rows[LinkShares.TUNNEL_HEALTH] = listOf(mapOf("app_id" to "open-tunnel", "accessibility" to null, "listener" to null, "ai_source" to "none", "last_seen_at" to wall - r.nextLong(3 * 3_600_000L)))
      rows[LinkShares.NEW_DEVICES] = List(r.nextInt(3)) { mapOf("first_seen_at" to wall - r.nextLong(2 * 86_400_000L), "label" to "iPhone or iPad", "acknowledged" to r.nextInt(2).toLong()) }
      rows[LinkShares.WHO_IS_HOME] = List(r.nextInt(4)) { personRow() }
      rows[LinkShares.SUGGESTIONS] = List(r.nextInt(5)) {
        mapOf("id" to it.toLong(), "kind" to "bill", "title" to hostile(), "item_id" to null, "due_at" to null, "state" to listOf("waiting", "done", "skipped")[r.nextInt(3)],
          "created_at" to wall - 1000, "expires_at" to wall + r.nextLong(-3_600_000L, 86_400_000L))
      }
      rows[LinkShares.DEPUTY_WAITING] = List(r.nextInt(3)) { mapOf("id" to it.toLong(), "label" to hostile(), "due_at" to null, "state" to listOf("waiting_for_ok", "draft", "done")[r.nextInt(3)]) }
      rows[LinkShares.BRIEFING] = List(r.nextInt(6)) {
        // Inflow's own who-is-home line names people; Halo must drop it.
        val home = r.nextInt(5) == 0
        mapOf("line_id" to it.toLong(), "kind" to if (home) "home" else listOf("bill", "event", "money", "medicine")[r.nextInt(4)],
          "text" to if (home) "${names[r.nextInt(names.size)]} is home" else hostile(), "at" to null, "personal" to r.nextInt(2).toLong())
      }
    }
    refill()

    lateinit var loop: LinkReadLoop
    val query: (ReadShare) -> List<RawRow> = { share ->
      LinkStatus.read(share, { authority, owner ->
        if (ShareOwners.OWNER[authority] != owner) fail("trust asked for $authority with owner $owner")
        mode[authority] != Mode.MISSING && mode[authority] != Mode.UNTRUSTED
      }) { s ->
        if (mode[s.authority] == Mode.MISSING || mode[s.authority] == Mode.UNTRUSTED) fail("queried ${s.name} without the trust check passing")
        if (!needs(readLinks, s)) fail("queried ${s.name} though no switch on at the read needs it ($readLinks)")
        val out = when (mode[s.authority]) {
          Mode.SERVES -> rows[s] ?: emptyList()
          else -> emptyList() // a hang past the timeout and an empty cursor both give no rows
        }
        out
      }.rows.also { served[share] = it.isNotEmpty() }
    }
    var pulse = PulseState()
    var lastShieldShown: Long? = null
    var shieldWentOff = false
    loop = LinkReadLoop(
      links = { links },
      query = query,
      background = { task -> val l = links; background.add { readLinks = l; served = HashMap(); task() } },
      main = { task -> val m = served; main.add(now to { served = m; task() }) },
      postDelayed = { delay ->
        if (delay < 0 || delay > RereadGate.MIN_GAP_MS + RereadGate.SETTLE_MS) fail("a read posted $delay ms ahead")
        if (requesting == "ping" && delay < RereadGate.SETTLE_MS) fail("a ping read before 5 s")
        posted = { loop.read() }
        postedAt = now + delay
      },
      remove = { posted = null; postedAt = null },
      clock = { now },
      landed = { s ->
        // A refused, missing or timed-out share counts as no data.
        for ((share, gave) in served) if (!gave) {
          val empty = when (share) {
            LinkShares.SHIELD -> s.shield == null
            LinkShares.TUNNEL_HEALTH -> s.tunnelSeenAt == null
            LinkShares.NEW_DEVICES -> s.newDevices.isEmpty()
            LinkShares.WHO_IS_HOME -> s.home.isEmpty()
            LinkShares.SUGGESTIONS -> s.suggestions.isEmpty()
            LinkShares.DEPUTY_WAITING -> s.deputy.isEmpty()
            else -> s.briefing.isEmpty()
          }
          if (!empty) fail("${share.name} gave no data but Halo holds some")
        }
      },
      cleared = { pulse = PulseState() },
    )

    fun runMain() {
      while (true) {
        val i = main.indexOfFirst { it.first <= now }
        if (i < 0) break
        main.removeAt(i).second()
      }
      val p = posted
      if (p != null && postedAt!! <= now) {
        posted = null
        postedAt = null
        if (reads.isNotEmpty() && now - reads.last() < RereadGate.MIN_GAP_MS) fail("two reads within a minute: ${reads.last()} and $now")
        reads += now
        trace += "read with $links"
        p()
      }
    }

    fun check() {
      val s = loop.snapshot
      if (LinkReads.keep(s, links) != s) fail("Halo holds rows of a switch that is off: $links")
      if (!links.any && s != LinkSnapshot()) fail("every switch is off but Halo holds rows")
      for (l in listOf(true, false)) {
        val aod = LinkSurfaces.aod(s, links, locked = l, now = wall)
        val card = LinkSurfaces.notchCard(s, links, locked = l, now = wall)
        val all = listOfNotNull(aod.waiting, aod.briefingHead) + aod.waitingTitles + aod.briefing + listOfNotNull(card?.head) + (card?.lines ?: emptyList())
        for (n in names) if (all.any { it.contains(n) }) fail("a name of a person at home showed: $all")
        if (l) {
          if (aod.waitingTitles.isNotEmpty() || aod.briefing.isNotEmpty()) fail("another app's text on the lock screen: $aod")
          if (aod.waiting != null && !countPhrase.matches(aod.waiting!!)) fail("locked waiting row is not Halo's phrase: ${aod.waiting}")
          if (aod.briefingHead != null && aod.briefingHead != LinkSurfaces.BRIEFING_READY) fail("locked briefing head: ${aod.briefingHead}")
          if (card != null) fail("the Notch card exists while locked")
        }
        if (!links.waitingAod && (aod.waiting != null || aod.waitingTitles.isNotEmpty())) fail("waiting rows with their switch off")
        if (!links.briefing && (aod.briefingHead != null || aod.briefing.isNotEmpty())) fail("briefing rows with their switch off")
        if (!l) {
          val personal = s.briefing.filter { it.personal }.map { it.text }.toSet() - s.briefing.filter { !it.personal }.map { it.text }.toSet()
          if (!links.briefingPrivate && aod.briefing.any { it in personal || it.endsWith("at home") }) fail("a private line without its switch: ${aod.briefing}")
          if (card != null && card.lines.any { it in personal || it.endsWith("at home") }) fail("a private line on the Notch card: ${card.lines}")
          if (aod.briefing.any { line -> s.briefing.none { it.text == line && it.kind != LinkSurfaces.HOME_KIND } && !line.endsWith("at home") }) fail("a briefing line from nowhere: ${aod.briefing}")
        }
      }
    }

    repeat(160) {
      when (r.nextInt(16)) {
        0, 1 -> {
          val old = links
          links = when (r.nextInt(7)) {
            0 -> links.copy(shieldPulse = !links.shieldPulse)
            1 -> links.copy(waitingPulse = !links.waitingPulse)
            2 -> links.copy(waitingAod = !links.waitingAod)
            3 -> links.copy(bubble = !links.bubble)
            4 -> links.copy(briefing = !links.briefing)
            5 -> links.copy(briefingPrivate = !links.briefingPrivate)
            else -> if (r.nextBoolean()) SettingsLinks() else SettingsLinks(true, true, true, true, true, true)
          }
          if (links != old) { trace += "switches $links"; loop.settingsChanged() }
        }
        2 -> { trace += "CHANGED ping"; requesting = "ping"; loop.ping(); requesting = "" }
        3 -> { trace += "app opened"; loop.opened() }
        4 -> { trace += "always-on screen shown"; loop.stale() }
        5 -> { val a = owners[r.nextInt(owners.size)]; mode[a] = Mode.entries[r.nextInt(Mode.entries.size)]; trace += "$a now ${mode[a]}" }
        6 -> { refill(); trace += "the apps' rows changed" }
        7 -> { locked = !locked }
        8 -> if (background.isNotEmpty()) { trace += "reader runs"; background.removeFirst()() }
        9 -> if (r.nextInt(6) == 0) { trace += "service stops"; loop.stop() }
        10, 11 -> { val d = listOf(500L, 5_000L, 30_000L, 61_000L, 16 * 60_000L)[r.nextInt(5)]; now += d; wall += d }
        12 -> if (r.nextInt(8) == 0) { wall += listOf(-3_600_000L, 3_600_000L, -86_400_000L)[r.nextInt(3)]; trace += "wall clock set" }
        else -> runMain()
      }
      runMain()
      check()
      val s = loop.snapshot
      // The pulse, as Links.evaluate runs it.
      val shield = links.shieldPulse && LinkSurfaces.shieldAlert(s, wall)
      val waiting = links.waitingPulse && LinkSurfaces.waiting(s, wall).isNotEmpty()
      val quiet = r.nextInt(4) == 0
      if (!shield) shieldWentOff = true
      val step = LinkPulse.step(pulse, shield, waiting, quiet, wall)
      if (quiet && step.show != null) fail("a pulse in quiet hours")
      if (step.show == PulseKind.SHIELD) {
        lastShieldShown?.let { if (!shieldWentOff && wall >= it && wall - it < LinkPulse.SHIELD_EVERY_MS) fail("red pulse again after ${wall - it} ms") }
        lastShieldShown = wall
        shieldWentOff = false
      }
      if (step.nextAt != null && step.nextAt!! <= wall) fail("the next pulse check is not in the future")
      pulse = step.state
    }
  }

  @Test fun haloShowsOnlyWhatItsSwitchesAllowAndNothingFromAnotherAppWhileLocked() {
    for (seed in 1..400) play(seed)
  }
}
