package expo.modules.clipboardcore.core

import kotlin.random.Random
import org.junit.Assert.assertEquals
import org.junit.Assert.fail
import org.junit.Test

/**
 * Seeded state machine over the clip store. ClipStore itself needs SQLite, so [Store] mirrors its SQL (insert, newest by at then id, the
 * code delete, the pinned query) and asks the same pure rules for every decision: CapturePolicy (pause, never-save list, the refused-copy
 * mark), ClipKind, CaptureGate (repeat and dismissed), Expiry (sweep due, sweep per row, code bounds, pin columns) and ClipLinks (who may
 * read, the pinned page). ClipStoreWiringTest pins those calls in ClipStore.
 *
 * Moves: copies seen by the service (from apps, a never-save app, Strongroom, during a pause), copies the service missed, app opens (the
 * read of what is on the clipboard), process deaths, the wall clock moving with real time or jumping forward or back, pin, unpin,
 * delete, clear all, reuse, retention changes, the selection-menu save, the Nexus switch and share reads by Nexus or another app.
 *
 * Invariants after every move: hidden kinds hold no text; nothing copied from Strongroom, a never-save app or during a pause is saved; a
 * code lives under 10 minutes of real time plus the clock's backward jumps; an unpinned clip lives under its retention plus an hour (the
 * sweep runs hourly) plus the backward jumps; a pinned clip (not a code) goes only by delete; after a full sweep no clip is dated after
 * now (`at` is the newest-clip key); the newest clip deleted is not saved again by the next app open in the same process; the share
 * serves exactly the pinned text clips that are not codes, capped, only to Nexus while the switch is on, and never writes.
 */
class ClipStoreStateMachineTest {
  private companion object {
    const val DAY = 86_400_000L
    const val MIN = 60_000L
    const val STRONGROOM = "com.haroon.strongroom"
    const val NEVER = "com.never.app"
    val APPS = listOf("com.a.app", "com.b.app", NEVER, STRONGROOM, null)
    val LONG = "x".repeat(1999) + "😀" + "y".repeat(600)
    val TEXTS = listOf(
      "hello", "meet at 5", "https://example.com/a?b=1", "482913", "482 913", "١٢٣٤٥٦", "12-11-2026",
      "call 0300 1234567", LONG, "pay PK36SCBL0000001123456702", "  ", "48 21 93",
    )
    const val SEEDS = 400
    const val STEPS = 260
  }

  /** What is on the system clipboard. [origin] is the app that really copied it (ghost); [refused] is true when policy refused that copy. */
  data class Content(val sensitive: Boolean, val text: String?, val uri: String?, val mime: String?, val stamp: Long, val origin: String?, val refused: Boolean) {
    val fingerprint: Int get() = (text ?: uri.toString()).hashCode()
  }

  class Row(
    val id: Long, var at: Long, var kind: String, var text: String?, val source: String?, var pinned: Boolean, var pinnedAt: Long?,
    // Ghost: the real time the clip's expiry counts from, backward clock jumps since then, since `at` was stamped, and where it came from.
    var anchorReal: Long, var backSinceAnchor: Long, var backSinceAt: Long, val origin: String?, val refused: Boolean,
    var cleanStamp: Boolean, var gen: Int = 0, var fp: Int = 0, var fwdSinceAnchor: Long = 0L,
  )

  class Store(val r: Random, val trace: MutableList<String>) {
    val rows = mutableListOf<Row>()
    var nextId = 1L
    var wall = 1_000 * DAY
    var real = 0L
    /** Process generation (ghost): a hidden clip can be remembered only by the process that saved it. */
    var gen = 0

    // Process memory.
    var lastFingerprint: Int? = null
    var lastFullPrune: Long? = null
    var dismissedHidden: Int? = null
    var fullSweptAt: Long? = null

    // Prefs.
    var dismissed: Int? = null
    var retention = Expiry.DEFAULT_DAYS
    var pausedUntil = CapturePolicy.NOT_PAUSED
    var never = setOf<String>()
    var nexus = false
    var refusedAt: Long? = null

    var clipboard: Content? = null

    // Ghosts.
    val pinnedGhost = mutableSetOf<Long>()
    var lastStamped: Long? = null
    /** The fingerprint of the newest clip the owner deleted, while the clipboard still holds it and no process died since. */
    var deletedNewest: Int? = null

    fun mayCapture(source: String?) = CapturePolicy.allows(pausedUntil, wall, source, never)

    fun newest(): Row? = rows.maxWithOrNull(compareBy<Row> { it.at }.thenBy { it.id })

    fun prune() {
      if (Expiry.fullPruneDue(lastFullPrune, wall)) return pruneAll()
      val (atOrBefore, after) = Expiry.codeGoneBounds(wall)
      rows.removeAll { it.kind == ClipKind.CODE.id && (it.at <= atOrBefore || it.at > after) }
    }

    fun pruneAll() {
      lastFullPrune = wall
      fullSweptAt = wall
      val it = rows.iterator()
      while (it.hasNext()) {
        val row = it.next()
        val recheck = if (row.kind == ClipKind.TEXT.id && (row.text?.length ?: Int.MAX_VALUE) <= 256) row.text else null
        when (val fate = Expiry.sweep(row.kind, recheck, row.at, row.pinned, row.pinnedAt, wall, retention)) {
          Expiry.Sweep.Delete -> it.remove()
          is Expiry.Sweep.Keep -> {
            if (fate.hide) { row.kind = ClipKind.CODE.id; row.text = null }
            fate.clamps["at"]?.let { v -> row.at = v }
            fate.clamps["pinned_at"]?.let { v -> row.pinnedAt = v }
          }
        }
      }
    }

    private fun gateSkips(via: String, fingerprint: Int): Boolean = CaptureGate.skip(via, fingerprint, lastFingerprint, dismissed, dismissedHidden = dismissedHidden)

    /** ClipStore.addId without images: the row id, or 0 when nothing was added. */
    fun add(kind: ClipKind, text: String?, source: String?, via: String, fingerprint: Int, content: Content?): Long {
      if (gateSkips(via, fingerprint)) return 0L
      lastFingerprint = fingerprint
      prune()
      if (!kind.hidden) {
        val n = newest()
        if (n != null && n.kind == kind.id && n.text == text) return 0L
      }
      val clean = rows.all { it.at <= wall }
      val row = Row(
        nextId++, wall, kind.id, text, source, false, null, real, 0L, 0L, content?.origin ?: source, content?.refused ?: false, clean,
      )
      row.gen = gen
      row.fp = fingerprint
      rows += row
      lastStamped = row.id
      dismissed = null
      dismissedHidden = null
      deletedNewest = null
      return row.id
    }

    fun capture(c: Content?, source: String?, via: String): Long {
      if (c == null || source == STRONGROOM || !mayCapture(source)) return 0L
      val kind = ClipKind.of(c.sensitive, c.text, if (c.text == null && c.uri != null) c.mime else null) ?: return 0L
      check(kind != ClipKind.IMAGE)
      return add(kind, if (kind.hidden) null else c.text ?: c.uri, source, via, c.fingerprint, c)
    }

    fun remove(id: Long) {
      val n = newest()
      rows.removeAll { it.id == id }
      pinnedGhost -= id
      if (n?.id != id) return
      forget(n.text)
    }

    fun clearAll() {
      val n = newest()
      rows.clear()
      pinnedGhost.clear()
      if (n != null) forget(n.text) else lastFingerprint = null
    }

    private fun forget(text: String?) {
      val forgotten = CaptureGate.forget(text, lastFingerprint)
      lastFingerprint = null
      dismissedHidden = forgotten.memory
      forgotten.disk?.let { dismissed = it }
    }

    fun setPinned(row: Row, pinned: Boolean) {
      Expiry.pinColumns(pinned, wall).forEach { (k, v) ->
        when (k) {
          "pinned" -> row.pinned = v == 1L
          "pinned_at" -> row.pinnedAt = v
          else -> fail("a pin change wrote $k")
        }
      }
      if (pinned && ClipKind.effective(row.kind, row.text) != ClipKind.CODE.id) pinnedGhost += row.id else pinnedGhost -= row.id
      // Unpinning restarts the clock of anything but a code (a code always ages from its copy).
      if (!pinned && ClipKind.effective(row.kind, row.text) != ClipKind.CODE.id) { row.anchorReal = real; row.backSinceAnchor = 0L; row.fwdSinceAnchor = 0L }
    }

    fun reuse(id: Long): String? {
      val row = rows.firstOrNull { it.id == id && it.kind == ClipKind.TEXT.id } ?: return null
      val text = row.text ?: return null
      row.cleanStamp = rows.all { it === row || it.at <= wall }
      row.at = wall
      row.gen = gen
      row.fp = text.hashCode()
      row.anchorReal = real; row.backSinceAnchor = 0L; row.backSinceAt = 0L; row.fwdSinceAnchor = 0L
      lastStamped = row.id
      lastFingerprint = text.hashCode()
      return text
    }

    fun recent(): List<Row> {
      prune()
      return rows.sortedWith(compareByDescending<Row> { if (it.pinned) 1 else 0 }.thenByDescending { it.at }.thenByDescending { it.id })
    }

    /** ClipStore.pinnedRows: the SQL picks pinned text rows with text after [since], by id; ClipLinks decides the rest. */
    fun pinnedRows(since: Long): List<Array<Any?>> = ClipLinks.pinnedPage(since) { s, limit ->
      rows.filter { it.pinned && it.kind == ClipKind.TEXT.id && it.text != null && it.id > s }.sortedBy { it.id }.take(limit)
        .map { ClipLinks.StoredPin(it.id, it.kind, it.text, it.pinned, it.pinnedAt ?: it.at, it.source) }
    }

    fun saveShared(raw: String, source: String?, pin: Boolean) {
      val prepared = SharedText.prepare(raw) ?: return
      if (source == STRONGROOM || !mayCapture(source)) return
      add(prepared.kind, prepared.text, source, "menu", prepared.fingerprint, Content(false, raw, null, null, wall, source, false))
      val id = if (prepared.text == null) {
        if (lastFingerprint != prepared.fingerprint) null
        else rows.filter { it.kind == prepared.kind.id && it.text == null }.maxWithOrNull(compareBy<Row> { it.at }.thenBy { it.id })?.id
      } else {
        rows.filter { it.kind == prepared.kind.id && it.text == prepared.text }.maxWithOrNull(compareBy<Row> { it.at }.thenBy { it.id })?.id
      }
      if (pin && id != null) setPinned(rows.first { it.id == id }, true)
    }

    fun advance(ms: Long) {
      real += ms
      wall += ms
    }

    fun jump(ms: Long) {
      wall += ms
      if (ms < 0) rows.forEach { it.backSinceAnchor -= ms; it.backSinceAt -= ms } else rows.forEach { it.fwdSinceAnchor += ms }
    }
  }

  private fun content(s: Store, r: Random, origin: String?, refused: Boolean): Content {
    if (origin == STRONGROOM) return Content(true, "hunter2-${r.nextInt(3)}", null, null, s.wall, origin, refused)
    return when (r.nextInt(10)) {
      0 -> Content(false, null, "content://files/f${r.nextInt(3)}", "application/pdf", s.wall, origin, refused)
      1 -> Content(true, "secret-${r.nextInt(3)}", null, null, s.wall, origin, refused)
      else -> Content(false, TEXTS[r.nextInt(TEXTS.size)], null, null, s.wall, origin, refused)
    }
  }

  private fun runSeed(seed: Int) {
    val r = Random(seed)
    val trace = mutableListOf<String>()
    val s = Store(r, trace)
    // An older build's rows: some codes saved as text, some pinned, some old.
    repeat(r.nextInt(6)) {
      val text = TEXTS[r.nextInt(TEXTS.size)]
      val pinned = r.nextInt(3) == 0
      val at = s.wall - r.nextLong(0, 40 * DAY)
      s.rows += Row(s.nextId++, at, "text", text, "com.a.app", pinned, if (pinned) at else null, s.real - (s.wall - at), 0L, 0L, "com.a.app", false, true)
      if (pinned && ClipKind.effective("text", text) == "text") s.pinnedGhost += s.nextId - 1
    }

    fun step(i: Int) {
      val move = r.nextInt(22)
      val beforeRows = s.rows.toList()
      val before = beforeRows.map { it.id }.toSet()
      var deletedOk = false
      when (move) {
        0, 1, 2 -> { // A copy the service sees.
          val origin = APPS[r.nextInt(APPS.size)]
          val allowed = s.mayCapture(origin)
          s.refusedAt = CapturePolicy.refusedAt(allowed, s.wall)
          s.clipboard = content(s, r, origin, !allowed || origin == STRONGROOM)
          s.deletedNewest = null
          trace += "copy from $origin (${(s.clipboard!!.text ?: s.clipboard!!.uri)?.take(24)}) allowed=$allowed"
          if (allowed) s.capture(s.clipboard, origin, "TYPE_VIEW_CLICKED")
        }
        3 -> { // A copy the service missed (it was off): the source is unknown.
          s.clipboard = content(s, r, null, false)
          s.deletedNewest = null
          trace += "missed copy (${(s.clipboard!!.text ?: s.clipboard!!.uri)?.take(24)})"
        }
        4, 5, 6 -> { // The app opens and reads the clipboard.
          val c = s.clipboard
          val gone = s.deletedNewest
          val allows = CapturePolicy.appOpenAllows(s.refusedAt, c?.stamp, s.pausedUntil, s.wall, s.never)
          val id = if (allows) s.capture(c, null, "app") else 0L
          trace += "app open allows=$allows added=$id"
          if (gone != null && c != null && c.fingerprint == gone && id != 0L) {
            fail("the deleted newest clip came back on app open")
          }
          s.recent()
        }
        7 -> { // Process death.
          s.lastFingerprint = null
          s.lastFullPrune = null
          s.dismissedHidden = null
          s.gen++
          s.deletedNewest = null
          trace += "process died"
        }
        8, 9 -> {
          val ms = listOf(1_000L, 30_000L, MIN, 4 * MIN, 9 * MIN, 10 * MIN, 30 * MIN, 2 * 60 * MIN, DAY, 6 * DAY)[r.nextInt(10)]
          s.advance(ms)
          trace += "time +$ms"
        }
        10 -> {
          val ms = listOf(-5_000L, -3 * MIN, -2 * 60 * MIN, -40 * DAY, -365 * DAY, 2 * MIN, 365 * DAY)[r.nextInt(7)]
          s.jump(ms)
          trace += "clock jumps $ms"
        }
        11, 12 -> {
          val row = s.rows.randomOrNull(r) ?: return
          val pin = !row.pinned
          s.setPinned(row, pin)
          trace += "${if (pin) "pin" else "unpin"} ${row.id}"
        }
        13, 14 -> {
          val row = s.rows.randomOrNull(r) ?: return
          val wasNewest = s.newest()?.id == row.id
          val c = s.clipboard
          val ghostOk = wasNewest && row.id == s.lastStamped && row.cleanStamp && row.backSinceAt == 0L &&
            c != null && !c.refused && row.origin == c.origin && rowHolds(row, c) && (row.text != null || row.gen == s.gen)
          s.remove(row.id)
          deletedOk = true
          s.deletedNewest = if (ghostOk) c!!.fingerprint else null
          trace += "delete ${row.id} newest=$wasNewest remembered=${s.deletedNewest != null}"
        }
        15 -> {
          if (r.nextInt(4) != 0) return
          val n = s.newest()
          val c = s.clipboard
          val ghostOk = n != null && n.id == s.lastStamped && n.cleanStamp && n.backSinceAt == 0L && c != null && !c.refused &&
            n.origin == c.origin && rowHolds(n, c) && (n.text != null || n.gen == s.gen)
          s.clearAll()
          deletedOk = true
          s.deletedNewest = if (ghostOk) c!!.fingerprint else null
          trace += "clear all"
        }
        16 -> {
          val row = s.rows.randomOrNull(r) ?: return
          val text = s.reuse(row.id)
          if (text != null) s.deletedNewest = null
          if (text != null) s.clipboard = Content(false, text, null, null, s.wall, row.origin, row.refused)
          trace += "reuse ${row.id} -> ${text != null}"
        }
        17 -> {
          s.retention = Expiry.CHOICES[r.nextInt(Expiry.CHOICES.size)]
          s.pruneAll()
          trace += "retention ${s.retention}"
        }
        18 -> {
          when (r.nextInt(4)) {
            0 -> s.pausedUntil = CapturePolicy.pauseUntil(CapturePolicy.TEN_MINUTES, s.wall)!!
            1 -> s.pausedUntil = CapturePolicy.pauseUntil(CapturePolicy.UNTIL_RESUMED, s.wall)!!
            2 -> s.pausedUntil = CapturePolicy.NOT_PAUSED
            else -> s.never = CapturePolicy.with(s.never, NEVER, NEVER !in s.never)
          }
          trace += "policy paused=${s.pausedUntil} never=${s.never}"
        }
        19 -> {
          val raw = TEXTS[r.nextInt(TEXTS.size)]
          val source = APPS[r.nextInt(APPS.size)]
          val pin = r.nextBoolean()
          s.saveShared(raw, source, pin)
          trace += "menu save from $source pin=$pin"
        }
        20 -> {
          s.nexus = !s.nexus
          trace += "nexus switch ${s.nexus}"
        }
        21 -> {
          val caller = listOf(ClipLinks.NEXUS_PACKAGE, "com.other.app", null)[r.nextInt(3)]
          checkShare(s, caller)
          trace += "share read by $caller"
        }
      }
      val added = s.rows.filter { it.id !in before }
      for (row in added) {
        if (row.origin == STRONGROOM) fail("a copy from Strongroom was saved (row ${row.id}, ${row.kind})")
        if (row.refused) fail("a copy policy refused was saved (row ${row.id}, from ${row.origin})")
      }
      if (!deletedOk) {
        for (id in s.pinnedGhost) if (s.rows.none { it.id == id }) fail("pinned clip $id went without a delete")
        // Nothing goes early: a code not before 10 minutes (or a clock that went back), anything else not before its retention.
        for (row in beforeRows) {
          if (s.rows.any { it.id == row.id }) continue
          val age = s.real - row.anchorReal + row.fwdSinceAnchor
          val code = ClipKind.effective(row.kind, row.text) == ClipKind.CODE.id
          if (code && age < Expiry.CODE_MS && row.backSinceAnchor == 0L) fail("code ${row.id} went after ${age / 1000} s")
          if (!code && age < s.retention * DAY) fail("clip ${row.id} (pinned=${row.pinned}) went after ${age / 60_000} min, retention ${s.retention}")
        }
      }
      checkStore(s, move in setOf(4, 5, 6, 17) || added.isNotEmpty())
    }

    for (i in 0 until STEPS) {
      try {
        // A share read can come before anything prunes in a new process (an older build's text codes are still text then).
        if (i == 0 && r.nextBoolean()) { s.nexus = true; checkShare(s, ClipLinks.NEXUS_PACKAGE) }
        step(i)
      } catch (e: AssertionError) {
        throw AssertionError("seed $seed step $i: ${e.message}\n" + trace.takeLast(25).joinToString("\n"), e)
      }
    }
  }

  /** The row was saved from exactly what [c] holds (the same fingerprint the gate compares). */
  private fun rowHolds(row: Row, c: Content): Boolean = row.fp == c.fingerprint

  private fun checkStore(s: Store, pruned: Boolean) {
    for (row in s.rows) {
      if (row.kind in setOf("secret", "code") && row.text != null) fail("hidden row ${row.id} (${row.kind}) holds text")
      if (row.source == STRONGROOM) fail("row ${row.id} is from Strongroom")
    }
    if (!pruned) return
    // A code dated ahead (the clock went back since the copy) goes at the next save or read, its real age unknown.
    for (row in s.rows) if (row.kind == ClipKind.CODE.id && row.at > s.wall) fail("code ${row.id} is dated ahead of now after a prune")
    // A clock that went back below the last full sweep runs a new one, so only a clip stamped after the last sweep can be dated ahead.
    s.lastFullPrune?.let { last ->
      for (row in s.rows) if (row.at > s.wall && row.at <= last) fail("clip ${row.id} is dated ahead of now and of the last full sweep")
    }
    for (row in s.rows) {
      val age = s.real - row.anchorReal
      if (row.kind == ClipKind.CODE.id) {
        if (age >= Expiry.CODE_MS + row.backSinceAnchor) fail("code ${row.id} is ${age / 1000} s old")
      } else if (!row.pinned) {
        val limit = s.retention * DAY + Expiry.FULL_PRUNE_MS + 2 * row.backSinceAnchor
        if (age >= limit) fail("clip ${row.id} is ${age / DAY} days old, retention ${s.retention}")
      }
    }
    val swept = s.fullSweptAt
    if (swept == s.lastFullPrune && swept != null && swept == s.wall) {
      for (row in s.rows) {
        if (row.at > s.wall) fail("after a full sweep clip ${row.id} (pinned=${row.pinned}) is dated ${(row.at - s.wall) / 1000} s ahead")
        val text = row.text?.takeIf { it.length <= 256 }
        if (ClipKind.effective(row.kind, text) != row.kind) fail("after a full sweep text clip ${row.id} still holds a code")
      }
    }
  }

  private fun checkShare(s: Store, caller: String?) {
    val snapshot = s.rows.map { listOf(it.id, it.at, it.kind, it.text, it.pinned, it.pinnedAt) }
    val served = mutableListOf<Array<Any?>>()
    if (ClipLinks.pinnedReader(s.nexus, caller)) {
      var since = 0L
      while (true) {
        val page = s.pinnedRows(since)
        if (page.isEmpty()) break
        if (page.size > ClipLinks.PINNED_MAX_ROWS) fail("a page of ${page.size} rows")
        served += page
        since = page.maxOf { it[0] as Long }
      }
    }
    assertEquals("the share wrote to the store", snapshot, s.rows.map { listOf(it.id, it.at, it.kind, it.text, it.pinned, it.pinnedAt) })
    if (!s.nexus || caller != ClipLinks.NEXUS_PACKAGE) {
      if (served.isNotEmpty()) fail("served ${served.size} rows to $caller with the switch ${s.nexus}")
      return
    }
    val expected = s.rows.filter { it.pinned && it.kind == ClipKind.TEXT.id && it.text != null && ClipKind.of(false, it.text, null) != ClipKind.CODE }
    assertEquals(expected.map { it.id }, served.map { it[0] as Long })
    for (row in served) {
      val text = row[1] as String
      val stored = expected.first { it.id == row[0] }.text!!
      if (text.length > ClipLinks.TEXT_MAX || !stored.startsWith(text) || text.length < minOf(stored.length, ClipLinks.TEXT_MAX - 1)) {
        fail("row ${row[0]} served ${text.length} chars of ${stored.length}")
      }
      if (text.isNotEmpty() && Character.isHighSurrogate(text.last())) fail("row ${row[0]} ends on half a character")
    }
  }

  @Test fun theClipStoreKeepsItsRulesThroughSeededRuns() {
    for (seed in 0 until SEEDS) runSeed(seed)
  }
}
