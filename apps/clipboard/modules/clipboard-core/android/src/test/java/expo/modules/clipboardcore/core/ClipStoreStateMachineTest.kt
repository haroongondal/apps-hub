package expo.modules.clipboardcore.core

import kotlin.random.Random
import org.junit.Assert.assertEquals
import org.junit.Assert.fail
import org.junit.Test

/**
 * Seeded state machine over the clip store. ClipStore itself needs SQLite, so [Store] mirrors its SQL (insert, newest by at then id, the
 * code delete, the pinned query) and asks the same pure rules for every decision: CapturePolicy (pause, never-save list, the refused-copy
 * mark), ClipKind, CaptureGate (repeats), Expiry (sweep due, sweep per row, code bounds, pin columns) and ClipLinks (who may
 * read, the pinned page). ClipStoreWiringTest pins those calls in ClipStore.
 *
 * Moves: copies seen by the service (from apps, a never-save app, Strongroom, during a pause), copies the service missed (from the same), the
 * app or the bubble opening (one read of what is on the clipboard, or none when our window gets no focus), pictures whose bytes come later, process deaths, the wall clock moving with real time or jumping forward or back, pin, unpin,
 * delete, clear all, a click that only says "copy", reuse, retention changes, the selection-menu save, the Nexus switch and share reads by Nexus or another app,
 * a text typed with a name, a clip given a name, and a saved text changed.
 *
 * Invariants after every move: hidden kinds hold no text; nothing copied from Strongroom, a never-save app or during a pause is saved; a
 * code lives under 10 minutes of real time plus the clock's backward jumps; an unpinned clip lives under its retention plus an hour (the
 * sweep runs hourly) plus the backward jumps; a pinned clip (not a code) goes only by delete; after a full sweep no clip is dated after
 * now (`at` is the newest-clip key); a clip the owner deleted is never saved again by a read, whatever the
 * order of deletes, a signal or a process death, while a new copy, also of the same thing, and a copy not read yet are saved; the share
 * serves exactly the pinned text clips that are not codes, capped, only to Nexus while the switch is on, and never writes; a saved text stays
 * as it was saved, until its own delete, never crosses the share, and changes nothing of the rules above for the clips.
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
      "call 0300 1234567", LONG, "pay PK36SCBL0000001123456702", "pay PK36 SCBL 0000\n0011 2345 6702", "  ", "48 21 93",
    )
    const val SEEDS = 400
    const val STEPS = 260
  }

  /** What is on the system clipboard. [origin] is the app that really copied it (ghost); [refused] is true when policy refused that copy. */
  data class Content(
    val sensitive: Boolean, val text: String?, val uri: String?, val mime: String?, val stamp: Long, val origin: String?, val refused: Boolean,
    val missed: Boolean = false,
    /** Ghost: which picture an image address shows; an app such as Chrome gives each copy of one picture a new address. */
    val picture: Int? = null,
  ) {
    val fingerprint: Int get() = (text ?: uri.toString()).hashCode()
  }

  class Row(
    val id: Long, var at: Long, var kind: String, var text: String?, val source: String?, var pinned: Boolean, var pinnedAt: Long?,
    // Ghost: the real time the clip's expiry counts from, clock jumps since then, and where it came from.
    var anchorReal: Long, var backSinceAnchor: Long, val origin: String?, val refused: Boolean, val via: String = "",
    var fp: Int = 0, val picture: Int? = null, var fwdSinceAnchor: Long = 0L,
    /** The name of a saved text; null for a clip of the history. */
    var label: String? = null,
  )

  class Store(val r: Random, val trace: MutableList<String>) {
    val rows = mutableListOf<Row>()
    /** ClipSchema.HISTORY. */
    val history get() = rows.filter { it.label == null }
    var nextId = 1L
    /** A present-day date, so no run of backward jumps goes before 1970. */
    var wall = 20_000 * DAY
    var real = 0L

    // Process memory.
    var lastFingerprint: Int? = null
    var lastFullPrune: Long? = null
    var fullSweptAt: Long? = null

    // Prefs.
    var retention = Expiry.DEFAULT_DAYS
    var pausedUntil = CapturePolicy.NOT_PAUSED
    var never = setOf<String>()
    var nexus = false
    var settledAt = 0L
    var spells = emptyList<ListedSpells.Spell>()

    var clipboard: Content? = null
    /** A picture whose bytes are still coming in (ClipStore.captureImage's thread); [slow] makes the next ones wait for [finishRead]. */
    var reading: Triple<Content, String?, String>? = null
    var slow = false
    /** The last picture claimed whose bytes did not come in, or not yet. */
    var unread: Int? = null

    // Ghosts.
    /** The store has finished with the copy on the clipboard: saved it, found it a repeat, or put it there itself. */
    var judged = false
    val pinnedGhost = mutableSetOf<Long>()
    /** Every saved text the owner has not deleted, as last saved. */
    val savedGhost = mutableMapOf<Long, Pair<String, String>>()
    /** The owner deleted the clip the clipboard still holds, after it was judged: no read may save it again. */
    var deleted = false
    /** A refusal, a pause or a clock change came after the copy on the clipboard, so a read need not save it. A delete never counts. */
    var settledSince = false

    fun mayCapture(source: String?) = CapturePolicy.allows(pausedUntil, wall, source, never)

    fun settled(): Long = CapturePolicy.settled(settledAt, wall).also { settledAt = it }

    fun settle(until: Long) { if (until > settled()) settledAt = until }

    /** ClipStore.maySave: every read asks it before the clipboard's content is read. */
    fun maySave(source: String?, stamp: Long): Boolean =
      mayCapture(source) && !ListedSpells.covers(spells, stamp) && CapturePolicy.appOpenAllows(settled(), stamp, pausedUntil, wall, never)

    /** ClipStore.read. */
    fun read(source: String?, via: String): Long = clipboard?.let { if (maySave(source, it.stamp)) capture(it, source, via) else 0L } ?: 0L

    fun newest(): Row? = history.maxWithOrNull(compareBy<Row> { it.at }.thenBy { it.id })

    fun prune() {
      if (Expiry.fullPruneDue(lastFullPrune, wall)) return pruneAll()
      val (atOrBefore, after) = Expiry.codeGoneBounds(wall)
      rows.removeAll { it.kind == ClipKind.CODE.id && (it.at <= atOrBefore || it.at > after) }
    }

    fun pruneAll() {
      lastFullPrune = wall
      fullSweptAt = real
      val it = rows.iterator()
      while (it.hasNext()) {
        val row = it.next()
        if (row.label != null) continue // ClipSchema.sweepSelect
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

    /** The row was saved from exactly what [c] holds: the same text or address, or the same picture. */
    fun holds(row: Row, c: Content): Boolean = row.fp == c.fingerprint || (c.picture != null && row.picture == c.picture)

    /** A new copy reaches the clipboard; [seen]: the service gets an event for it. */
    fun copied(c: Content, seen: Boolean) {
      clipboard = c
      deleted = false
      judged = false
      settledSince = false
      if (seen) signal(c.origin)
    }

    /** An event the service takes for a copy from [source]: a real copy, or only a click whose text holds the word. */
    fun signal(source: String?): Long {
      if (mayCapture(source)) return read(source, "TYPE_VIEW_CLICKED")
      settle(wall + CapturePolicy.REFUSED_GRACE_MS)
      settledSince = true
      return 0L
    }

    /** The app or the bubble opens and reads the clipboard. */
    fun open(): Long {
      val id = read(null, "app")
      recent()
      return id
    }

    /** [app] is in front at this moment, then another app is. */
    fun inFront(app: String?) {
      spells = ListedSpells.note(ListedSpells.note(spells, CapturePolicy.listed(app, never), wall), false, wall)
    }

    fun died() {
      reading = null
      unread = null
      lastFingerprint = null
      lastFullPrune = null
    }

    fun resume() {
      settle(wall)
      pausedUntil = CapturePolicy.NOT_PAUSED
      settledSince = true
    }

    /** ClipStore.addId: the row id, or 0 when nothing was added. */
    fun add(kind: ClipKind, text: String?, source: String?, via: String, fingerprint: Int, content: Content?, claimed: Boolean = false): Long {
      if (CaptureGate.skip(fingerprint, lastFingerprint, claimed)) return 0L
      lastFingerprint = fingerprint
      prune()
      if (!kind.hidden) {
        val n = newest()
        if (n != null && n.kind == kind.id && n.text == text) return 0L
      }
      val row = Row(
        nextId++, wall, kind.id, text, source, false, null, real, 0L, content?.origin ?: source, content?.refused ?: false, via, fingerprint,
        content?.picture,
      )
      rows += row
      return row.id
    }

    private fun capture(c: Content, source: String?, via: String): Long {
      val kind = ClipKind.of(c.sensitive, c.text, if (c.text == null && c.uri != null) c.mime else null) ?: return 0L
      if (kind != ClipKind.IMAGE) return add(kind, if (kind.hidden) null else c.text ?: c.uri, source, via, c.fingerprint, c).also { judge(c) }
      if (CaptureGate.skip(c.fingerprint, lastFingerprint)) {
        if (c.fingerprint != unread) judge(c)
        return 0L
      }
      if (reading != null) return 0L
      lastFingerprint = c.fingerprint
      unread = c.fingerprint
      reading = Triple(c, source, via)
      return if (slow) 0L else finishRead(ok = true)
    }

    /** The end of [captureImage]'s thread: the bytes are in ([ok]), or the read failed. */
    fun finishRead(ok: Boolean): Long {
      val (c, source, via) = reading ?: return 0L
      reading = null
      if (!ok || !maySave(source, c.stamp)) return 0L
      unread = null
      // ClipStore.isNewestImage: the same bytes as the newest clip.
      val repeat = newest()?.let { it.kind == ClipKind.IMAGE.id && it.picture == c.picture } == true
      return (if (repeat) 0L else add(ClipKind.IMAGE, c.uri, source, via, c.fingerprint, c, claimed = true)).also { judge(c) }
    }

    private fun judge(c: Content) {
      settle(c.stamp)
      if (clipboard?.let { it.stamp == c.stamp && it.fingerprint == c.fingerprint } == true) judged = true
    }

    private fun ghostDelete(gone: List<Row>) {
      val c = clipboard ?: return
      // The limit in [jump] again: a copy time ahead of the clock when its clip is deleted.
      if (judged && c.stamp <= wall && gone.any { holds(it, c) }) deleted = true
    }

    fun remove(id: Long) {
      ghostDelete(rows.filter { it.id == id })
      lastFingerprint = null
      rows.removeAll { it.id == id }
      pinnedGhost -= id
      savedGhost -= id
    }

    fun clearAll() {
      ghostDelete(history)
      lastFingerprint = null
      rows.removeAll { it.label == null }
      pinnedGhost.clear()
    }

    /** ClipStore.saveText: null [id] is a text typed in the sheet. */
    fun saveText(id: Long?, name: String, text: String): SavedText {
      val ready = SavedText.check(name, text)
      if (ready != SavedText.SAVED) return ready
      val row = rows.firstOrNull { it.id == id && it.kind == ClipKind.TEXT.id }
      if (row != null) {
        if (row.label == null) { ghostDelete(listOf(row)); row.pinnedAt = wall }
        row.label = name
        row.text = text
        row.pinned = true
        lastFingerprint = null
        pinnedGhost -= row.id
        savedGhost[row.id] = name to text
        return ready
      }
      rows += Row(nextId++, wall, ClipKind.TEXT.id, text, null, true, wall, real, 0L, null, false, "typed", text.hashCode(), label = name)
      savedGhost[nextId - 1] = name to text
      return ready
    }

    fun setPinned(row: Row, pinned: Boolean) {
      if (row.label != null) return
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

    /** A tap on a clip: Clipboard puts it on the clipboard itself. */
    fun put(id: Long): Boolean {
      val text = reuse(id) ?: return false
      val row = rows.first { it.id == id }
      copied(Content(row.label != null, text, null, null, wall, row.origin, row.refused), seen = false)
      settle(wall)
      judged = true
      return true
    }

    private fun reuse(id: Long): String? {
      val row = rows.firstOrNull { it.id == id && it.kind == ClipKind.TEXT.id } ?: return null
      val text = row.text ?: return null
      if (row.label != null) return text
      row.at = wall
      row.fp = text.hashCode()
      row.anchorReal = real; row.backSinceAnchor = 0L; row.fwdSinceAnchor = 0L
      lastFingerprint = text.hashCode()
      return text
    }

    fun recent(): List<Row> {
      prune()
      return rows.sortedWith(compareByDescending<Row> { if (it.pinned) 1 else 0 }.thenByDescending { it.at }.thenByDescending { it.id })
    }

    fun savedTexts(): List<String> = rows.filter { it.label != null }.mapNotNull { it.text }

    /** The words of a saved text, whatever the spaces between them. */
    fun saysASavedText(text: String?) = text?.filterNot(Char::isWhitespace) in savedTexts().map { it.filterNot(Char::isWhitespace) }

    /** ClipStore.pinnedRows: the SQL picks pinned text rows with text after [since], by id; ClipLinks decides the rest. */
    fun pinnedRows(since: Long): List<Array<Any?>> = ClipLinks.pinnedPage(since, savedTexts()) { s, limit ->
      history.filter { it.pinned && it.kind == ClipKind.TEXT.id && it.text != null && it.id > s }.sortedBy { it.id }.take(limit)
        .map { ClipLinks.StoredPin(it.id, it.kind, it.text, it.pinned, it.pinnedAt ?: it.at, it.source, it.label) }
    }

    fun saveShared(raw: String, source: String?, pin: Boolean) {
      val prepared = SharedText.prepare(raw) ?: return
      if (source == STRONGROOM || !mayCapture(source)) return
      add(prepared.kind, prepared.text, source, "menu", prepared.fingerprint, Content(false, raw, null, null, wall, source, false))
      val id = if (prepared.text == null) {
        if (lastFingerprint != prepared.fingerprint) null
        else history.filter { it.kind == prepared.kind.id && it.text == null }.maxWithOrNull(compareBy<Row> { it.at }.thenBy { it.id })?.id
      } else {
        history.filter { it.kind == prepared.kind.id && it.text == prepared.text }.maxWithOrNull(compareBy<Row> { it.at }.thenBy { it.id })?.id
      }
      if (pin && id != null) setPinned(rows.first { it.id == id }, true)
    }

    fun advance(ms: Long) {
      real += ms
      wall += ms
    }

    fun jump(ms: Long) {
      wall += ms
      // Limit: a copy time ahead of a clock that went back is refused, but judged like a new one once the clock has passed it again.
      clipboard?.takeIf { it.stamp > wall }?.let {
        deleted = false
        judged = false
        clipboard = it.copy(refused = ListedSpells.covers(spells, it.stamp))
      }
      if (ms < 0) settledSince = true
      if (ms < 0) rows.forEach { it.backSinceAnchor -= ms } else rows.forEach { it.fwdSinceAnchor += ms }
    }
  }

  private fun content(s: Store, r: Random, origin: String?, refused: Boolean): Content {
    if (origin == STRONGROOM) return Content(true, "hunter2-${r.nextInt(3)}", null, null, s.wall, origin, refused)
    return when (r.nextInt(12)) {
      0 -> Content(false, null, "content://files/f${r.nextInt(3)}", "application/pdf", s.wall, origin, refused)
      1 -> Content(true, "secret-${r.nextInt(3)}", null, null, s.wall, origin, refused)
      2 -> picture(s, r.nextInt(2), origin, refused)
      3 -> r.nextInt(2).let { picture(s, it, origin, refused, address = "gallery/$it") }
      else -> Content(false, TEXTS[r.nextInt(TEXTS.size)], null, null, s.wall, origin, refused)
    }
  }

  private var addresses = 0
  private fun picture(s: Store, picture: Int, origin: String?, refused: Boolean = false, address: String = "browser/${addresses++}") =
    Content(false, null, "content://$address", "image/png", s.wall, origin, refused, picture = picture)

  private fun runSeed(seed: Int) {
    val r = Random(seed)
    val trace = mutableListOf<String>()
    val s = Store(r, trace)
    // An older build's rows: some codes saved as text, some pinned, some old.
    repeat(r.nextInt(6)) {
      val text = TEXTS[r.nextInt(TEXTS.size)]
      val pinned = r.nextInt(3) == 0
      val at = s.wall - r.nextLong(0, 40 * DAY)
      s.rows += Row(s.nextId++, at, "text", text, "com.a.app", pinned, if (pinned) at else null, s.real - (s.wall - at), 0L, "com.a.app", false, fp = text.hashCode())
      if (pinned && ClipKind.effective("text", text) == "text") s.pinnedGhost += s.nextId - 1
    }

    fun step(i: Int) {
      val finishing = s.reading?.first?.takeIf { r.nextBoolean() }
      val move = if (finishing != null) -1 else r.nextInt(27)
      // A person takes a moment between two things, longer than the grace after a refused copy.
      s.settled() // ClipStore.noteWindow: windows change before the next copy.
      s.advance(3_000)
      val beforeRows = s.rows.toList()
      val before = beforeRows.map { it.id }.toSet()
      var deletedOk = false
      s.slow = r.nextInt(3) == 0
      /** Its bytes are not in, or another picture is being read, so there is nothing to save yet. */
      fun waiting(c: Content) = c.picture != null && (s.reading != null || s.unread == c.fingerprint)
      when (move) {
        -1 -> { // The bytes of a slow picture come in, or its read fails.
          val c = finishing!!
          val ok = r.nextInt(5) != 0
          val current = s.clipboard?.stamp == c.stamp && !s.settledSince
          trace += "picture read ok=$ok added=${s.finishRead(ok)}"
          if (ok && current && !c.refused && c.stamp != s.pausedUntil && !ListedSpells.covers(s.spells, c.stamp) && s.history.none { s.holds(it, c) }) {
            fail("a picture whose bytes came in was not saved")
          }
        }
        0, 1, 2 -> { // A copy the service sees.
          val origin = APPS[r.nextInt(APPS.size)]
          val allowed = s.mayCapture(origin)
          val c = content(s, r, origin, !allowed || origin == STRONGROOM)
          val kept = s.lastFingerprint == c.fingerprint || s.history.any { s.holds(it, c) }
          if (origin == STRONGROOM) s.inFront(origin) // It only copies from its own open screen; another listed app may do so from behind.
          trace += "copy from $origin (${(c.text ?: c.uri)?.take(24)} ${c.picture}) allowed=$allowed"
          val busy = c.picture != null && s.reading != null
          s.copied(c, seen = true)
          // Also right after the same clip was deleted. Not in the millisecond a timed pause ends, which counts as the pause, and a clock that
          // went back can put the copy inside an old never-save time.
          if (allowed && !kept && !busy && !waiting(c) && c.stamp != s.pausedUntil && !ListedSpells.covers(s.spells, c.stamp) && s.history.none { s.holds(it, c) }) {
            fail("a new copy was not saved")
          }
        }
        3 -> { // A copy the service missed (an app's own button): only the app in front and the copy time are known.
          val origin = APPS[r.nextInt(APPS.size)]
          s.inFront(origin)
          s.copied(content(s, r, origin, !s.mayCapture(origin)).copy(missed = true), seen = false)
          trace += "missed copy from $origin (${(s.clipboard!!.text ?: s.clipboard!!.uri)?.take(24)})"
        }
        4, 5, 6 -> { // The app or the bubble opens and reads the clipboard.
          val c = s.clipboard
          // Already kept: judged by an earlier read, the last clip again, or a row (which can also reach its last day in this very open).
          val kept = c != null && (s.judged || s.lastFingerprint == c.fingerprint || s.history.any { s.holds(it, c) })
          if (r.nextInt(4) == 0) { // Our window got no focus in time: the list shows, the clipboard was not read.
            s.recent()
            trace += "open without a read"
            return checkStore(s, true)
          }
          val busy = c?.picture != null && s.reading != null
          trace += "open added=${s.open()}"
          if (c != null && !busy && !waiting(c) && c.missed && !c.refused && !s.settledSince && !kept && c.stamp != s.pausedUntil &&
            !ListedSpells.covers(s.spells, c.stamp) && ClipKind.of(c.sensitive, c.text, c.mime)?.hidden == false && s.history.none { s.holds(it, c) }
          ) fail("a copy the service missed was not saved on opening")
        }
        22, 23 -> { // A click whose text says "copy" but copies nothing.
          val source = APPS[r.nextInt(APPS.size)]
          trace += "signal without a copy from $source added=${s.signal(source)}"
        }
        7 -> { // Process death.
          s.died()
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
          s.remove(row.id)
          deletedOk = true
          trace += "delete ${row.id} onClipboard=${s.deleted}"
        }
        15 -> {
          if (r.nextInt(4) != 0) return
          s.clearAll()
          deletedOk = true
          trace += "clear all"
        }
        16 -> {
          val row = s.rows.randomOrNull(r) ?: return
          trace += "put back ${row.id} -> ${s.put(row.id)}"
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
            2 -> s.resume()
            else -> s.never = CapturePolicy.with(s.never, NEVER, NEVER !in s.never)
          }
          s.settledSince = true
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
        24, 25 -> { // "Save with a name" on a clip, Edit on a saved text, or a text typed in the sheet.
          val row = if (r.nextInt(3) == 0) null else s.rows.randomOrNull(r)
          val text = row?.text?.takeIf { r.nextBoolean() } ?: TEXTS[r.nextInt(TEXTS.size)]
          val name = listOf("Home", "Bank", "")[r.nextInt(3)]
          trace += "save ${row?.id} as $name (${text.take(24)}) -> ${s.saveText(row?.id, name, text)}"
        }
        26 -> { // Paste a saved text from the bubble.
          val row = s.rows.filter { it.label != null }.randomOrNull(r) ?: return
          val before = s.history.map { listOf(it.id, it.at, it.kind, it.text) }
          s.put(row.id)
          s.advance(3_000)
          val added = s.read(null, "app")
          trace += "paste saved ${row.id} added=$added"
          if (added != 0L || s.history.map { listOf(it.id, it.at, it.kind, it.text) } != before) fail("a pasted saved text changed the recent clips")
        }
      }
      val added = s.rows.filter { it.id !in before }
      for (row in added) {
        if (row.origin == STRONGROOM) fail("a copy from Strongroom was saved (row ${row.id}, ${row.kind})")
        if (row.refused) fail("a copy policy refused was saved (row ${row.id}, from ${row.origin})")
        if (s.deleted && row.label == null && row.via != "menu" && s.holds(row, s.clipboard!!)) fail("a deleted clip came back (row ${row.id}, ${row.kind})")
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
      // Saving a text with a name prunes nothing.
      checkStore(s, move in setOf(4, 5, 6, 17) || added.any { it.label == null })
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

  private fun checkStore(s: Store, pruned: Boolean) {
    assertEquals("saved texts, as saved", s.savedGhost.toMap(), s.rows.filter { it.label != null }.associate { it.id to (it.label to it.text) })
    for (row in s.rows) {
      if (row.kind in setOf("secret", "code") && row.text != null) fail("hidden row ${row.id} (${row.kind}) holds text")
      if (row.source == STRONGROOM) fail("row ${row.id} is from Strongroom")
    }
    if (!pruned) return
    // A code dated ahead (the clock went back since the copy) goes at the next save or read, its real age unknown.
    for (row in s.rows) if (row.kind == ClipKind.CODE.id && row.at > s.wall) fail("code ${row.id} is dated ahead of now after a prune")
    // A clock that went back below the last full sweep runs a new one, so only a clip stamped after the last sweep can be dated ahead.
    s.lastFullPrune?.let { last ->
      for (row in s.history) if (row.at > s.wall && row.at <= last) fail("clip ${row.id} is dated ahead of now and of the last full sweep")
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
    // By real time: a clock that jumps can land on the last sweep's wall time again.
    if (s.fullSweptAt == s.real) {
      for (row in s.history) {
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
    val expected = s.history.filter { it.pinned && it.kind == ClipKind.TEXT.id && it.text != null && !s.saysASavedText(it.text) && ClipKind.of(false, it.text, null) != ClipKind.CODE }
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

  // One named run per way a refused or deleted clip came back, so a failure says which.
  private fun store() = Store(Random(0), mutableListOf())
  private fun text(s: Store, text: String, origin: String = "com.a.app", refused: Boolean = false, sensitive: Boolean = false) =
    Content(sensitive, text, null, null, s.wall, origin, refused)
  private fun Store.newCopy(seen: Boolean = true, c: Store.() -> Content): Long { advance(3_000); copied(c(), seen); return newest()?.id ?: 0L }
  private fun Store.delete(id: Long) { advance(3_000); remove(id); advance(3_000) }

  @Test fun theTwoNewestClipsDeletedOneByOneStayDeleted() {
    for (firstGone in listOf(true, false)) {
      val s = store()
      val older = s.newCopy { text(this, "older") }
      val newest = s.newCopy { text(this, "newest") }
      s.delete(if (firstGone) older else newest)
      s.delete(if (firstGone) newest else older)
      assertEquals(0L, s.open())
    }
  }

  @Test fun aPictureCopiedTwiceAndDeletedStaysDeleted() {
    val s = store()
    val row = s.newCopy { picture(this, 1, "com.browser") }
    s.newCopy { picture(this, 1, "com.browser") }
    assertEquals("one row for the repeat", 1, s.rows.size)
    s.delete(row)
    assertEquals(0L, s.open())
  }

  @Test fun aPictureCopiedTwiceFromOneAddressAndDeletedStaysDeleted() {
    val s = store()
    val row = s.newCopy { picture(this, 1, "com.gallery", address = "gallery/1") }
    s.newCopy { picture(this, 1, "com.gallery", address = "gallery/1") }
    s.delete(row)
    assertEquals(0L, s.open())
  }

  @Test fun aDeletedPasswordStaysDeletedAroundAProcessDeath() {
    for (diedFirst in listOf(true, false)) {
      val s = store()
      val row = s.newCopy { text(this, "hunter2-0", sensitive = true) }
      if (diedFirst) s.died()
      s.delete(row)
      if (!diedFirst) s.died()
      assertEquals(0L, s.open())
    }
  }

  @Test fun aClipPutBackOnTheClipboardAndDeletedStaysDeleted() {
    val s = store()
    val older = s.newCopy { text(this, "older") }
    s.newCopy { text(this, "newest") }
    s.advance(3_000)
    s.put(older)
    s.delete(older)
    assertEquals(0L, s.open())
  }

  // The bubble's read got no focus in time, or the copy was made between the swipe and the end of Undo.
  @Test fun aCopyNotReadYetIsStillSavedAfterADelete() {
    for (all in listOf(true, false)) {
      val s = store()
      val older = s.newCopy { text(this, "older") }
      s.newCopy(seen = false) { text(this, "not read yet") }
      if (all) s.clearAll() else s.delete(older)
      s.advance(3_000)
      s.open()
      assertEquals("all=$all", listOf<String?>("not read yet"), s.rows.map { it.text })
    }
  }

  @Test fun aPictureStillBeingReadIsSavedAfterADelete() {
    val s = store()
    val older = s.newCopy { text(this, "older") }
    s.slow = true
    s.newCopy { picture(this, 1, "com.browser") }
    s.delete(older)
    s.finishRead(ok = true)
    assertEquals(listOf<Int?>(1), s.rows.map { it.picture })
  }

  @Test fun aPictureThatCouldNotBeReadIsNotJudged() {
    val s = store()
    val older = s.newCopy { text(this, "older") }
    s.slow = true
    s.newCopy { picture(this, 1, "com.browser") }
    s.finishRead(ok = false)
    assertEquals("not read again in the same process", 0L, s.open())
    s.delete(older)
    s.died()
    s.slow = false
    s.open()
    assertEquals(listOf<Int?>(1), s.rows.map { it.picture })
  }

  @Test fun aClickThatOnlySaysCopyDoesNotBringADeletedClipBack() {
    val s = store()
    s.delete(s.newCopy { text(this, "hello") })
    assertEquals(0L, s.signal("com.mail.app"))
  }

  @Test fun aClickThatOnlySaysCopyDoesNotSaveANeverSaveAppsCopy() {
    val s = store()
    s.never = setOf(NEVER)
    s.newCopy { text(this, "account", NEVER, refused = true) }
    s.advance(3_000)
    assertEquals(0L, s.signal("com.mail.app"))
    assertEquals("nor does the open after it", 0L, s.open())
  }

  @Test fun aClickThatOnlySaysCopyDoesNotSaveACopyFromAPauseThatEnded() {
    val s = store()
    s.pausedUntil = CapturePolicy.UNTIL_OFF
    s.newCopy(seen = false) { text(this, "private", refused = true) }
    s.advance(3_000)
    s.resume()
    s.advance(3_000)
    assertEquals(0L, s.signal("com.mail.app"))
  }

  @Test fun theSameThingCopiedAgainAfterADeleteIsSaved() {
    for (seen in listOf(true, false)) {
      val s = store()
      s.delete(s.newCopy { text(this, "hello") })
      s.newCopy(seen) { text(this, "hello") }
      s.open()
      assertEquals("seen=$seen", listOf<String?>("hello"), s.rows.map { it.text })
    }
  }

  @Test fun aClockCorrectedBackAfterResumeDoesNotPauseSavingAgain() {
    val s = store()
    s.pausedUntil = CapturePolicy.UNTIL_OFF
    s.resume()
    s.jump(-60_000)
    s.settled() // ClipStore.noteWindow: a window changes before the next copy.
    s.newCopy { text(this, "hello") }
    assertEquals(1, s.rows.size)
  }
}
