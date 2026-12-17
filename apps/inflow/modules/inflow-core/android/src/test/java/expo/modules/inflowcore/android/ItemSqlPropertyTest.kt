package expo.modules.inflowcore.android

import expo.modules.inflowcore.core.AiChannels
import expo.modules.inflowcore.core.AutopilotAccess
import expo.modules.inflowcore.core.Email
import expo.modules.inflowcore.core.NexusShares
import org.junit.Assert.assertEquals
import org.junit.Assert.fail
import org.junit.Test

/**
 * Seeded property test: random archives (apps, senders, OTPs, blocks, recording switches, picked chats, transactions and their sources,
 * the first-on time) and random reads, each SQL answer compared with a plain Kotlin model of the rules (R29, R44 and its one exception,
 * NEVER_SHARE, the first-on time). On a mismatch it prints the seed and the archive. A JDBC driver runs 300 seeds in about a second;
 * the sqlite3 command line (the Mac) runs 15 in about 6 s.
 */
class ItemSqlPropertyTest {
  private class Rng(seed: Long) {
    private var s = seed
    fun next(): Long {
      s += -0x61c8864680b583ebL
      var z = s
      z = (z xor (z ushr 30)) * -0x40a7b892e31b1a47L
      z = (z xor (z ushr 27)) * -0x6b2fb644ecceee15L
      return z xor (z ushr 31)
    }
    fun int(n: Int) = ((next() ushr 1) % n).toInt()
    fun chance(p: Int) = int(100) < p
    fun <T> pick(xs: List<T>) = xs[int(xs.size)]
  }

  private data class Item(
    val id: Long, val pkg: String, val at: Long, val sms: Boolean, val email: Boolean, val otp: Long?, val senderKey: String?, val conv: String?,
  )
  private data class Txn(val id: Long, val at: Long, val own: Boolean, val out: Boolean, val sources: List<Pair<Long, String>>, val tomb: Boolean)

  private val pkgs = listOf(
    "com.google.android.apps.messaging", Email.GMAIL, "com.whatsapp", "com.bank", "com.quiet", "com.haroon.strongroom", "com.haroon.inflow", "org.telegram",
  )
  private val senders = listOf(null, "num:1", "num:2", "num:3", "mail:a")
  private val convs = listOf(null, "k1", "k2", "k3")

  private fun model(items: List<Item>, blocks: Set<String>, notRecorded: Set<String>) = object {
    fun sendable(i: Item) = i.pkg !in notRecorded && "app:${i.pkg}" !in blocks && (i.senderKey == null || "sender:${i.senderKey}" !in blocks)
    fun smsOrEmail(i: Item) = i.sms || i.email || i.pkg in AiChannels.PKGS
    fun neverSend(i: Item) = i.otp == null && smsOrEmail(i) && sendable(i)
    fun queue(i: Item, since: Long, picked: Set<String>) = i.at >= since && i.otp == null &&
      (smsOrEmail(i) || (i.conv != null && "${i.pkg}|${i.conv}" in picked)) && i.pkg !in AutopilotAccess.NEVER_SHARE && sendable(i)
    fun byId(id: Long) = items.firstOrNull { it.id == id }
  }

  @Test fun everyFilterAgreesWithTheModelOverRandomArchives() {
    val probe = SqliteDb.open()
    val seeds = if (probe.fast) 300 else 15
    probe.close()
    for (seed in 1L..seeds) SqliteDb.open().use { db -> check(seed, db) }
    // The suite is not vacuous: across the seeds every filter both admitted and refused rows.
    for ((what, n) in seen) assertEquals(what, true, n.first > 0 && n.second > 0)
    assertEquals(setOf("queue", "ask", "nexus", "askTxns", "keepNeverSent"), seen.keys)
  }

  private val seen = mutableMapOf<String, Pair<Int, Int>>()
  private fun saw(what: String, admitted: Int, refused: Int) {
    val (a, b) = seen[what] ?: (0 to 0)
    seen[what] = (a + admitted) to (b + refused)
  }

  private fun check(seed: Long, db: SqliteDb) {
    val r = Rng(seed)
    val items = (1L..(5 + r.int(30))).map { id ->
      val pkg = r.pick(pkgs)
      val sms = r.chance(if (pkg == pkgs[0]) 80 else 15)
      Item(id, pkg, r.int(100).toLong(), sms, !sms && r.chance(if (pkg == Email.GMAIL) 70 else 10), if (r.chance(15)) 10_000L + r.int(5) else null, r.pick(senders), r.pick(convs))
    }
    val blocks = buildSet {
      pkgs.forEach { if (r.chance(12)) add("app:$it") }
      senders.filterNotNull().forEach { if (r.chance(20)) add("sender:$it") }
    }
    val recordRows = pkgs.filter { r.chance(30) }.associateWith { r.chance(50) }
    val notRecorded = recordRows.filterValues { !it }.keys
    val picked = buildSet { pkgs.forEach { p -> convs.filterNotNull().forEach { c -> if (r.chance(8)) add("$p|$c") } } }.toList()
    val since = r.int(100).toLong()
    val queued = items.filter { r.chance(70) }.map { it.id }
    val fast = queued.filter { r.chance(30) }.toSet()
    val txns = (1L..r.int(15)).map { id ->
      val sources = items.filter { r.chance(8) }.map { it.id to r.pick(listOf("SMS", "EMAIL", "NOTIFICATION", "SMS,NOTIFICATION", "SMS_NOTIFICATION")) }
      Txn(id, r.int(100).toLong(), r.chance(15), r.chance(70), sources, r.chance(10))
    }
    val usedSources = mutableSetOf<Long>()
    // txn_sources.item_id is UNIQUE: each item is the source of at most one transaction.
    val txnsUnique = txns.map { t -> t.copy(sources = t.sources.filter { usedSources.add(it.first) }) }

    for (i in items) {
      db.exec(
        "INSERT INTO items(id, hash, pkg, app_label, sender, sender_key, conversation_key, text, posted_at, captured_at, search, otp_expires_at, sms_hash, email_hash) " +
          "VALUES (?, ?, ?, 'App', 'S', ?, ?, ?, ?, ?, '', ?, ?, ?)",
        i.id, "h${i.id}", i.pkg, i.senderKey, i.conv, "t${i.id}", i.at, i.at, i.otp, if (i.sms) "s${i.id}" else null, if (i.email) "e${i.id}" else null,
      )
    }
    blocks.forEach { db.exec("INSERT INTO ai_blocks VALUES (?)", it) }
    recordRows.forEach { (p, on) -> db.exec("INSERT INTO apps VALUES (?, 'L', ?, NULL)", p, if (on) 1L else 0L) }
    queued.forEach { db.exec("INSERT INTO ai_queue(item_id, at, fast) VALUES (?, ?, ?)", it, 1000 - it, if (it in fast) 1L else 0L) }
    for (t in txnsUnique) {
      db.exec("INSERT INTO txns(id, direction, amount_minor, currency, account, at, own) VALUES (?, ?, 1, 'PKR', 'a', ?, ?)", t.id, if (t.out) "OUT" else "IN", t.at, if (t.own) 1L else 0L)
      t.sources.forEach { (item, ch) -> db.exec("INSERT INTO txn_sources(txn_id, item_id, channel, at) VALUES (?, ?, ?, 0)", t.id, item, ch) }
      if (t.tomb) t.sources.firstOrNull()?.let { db.exec("INSERT INTO tombstones VALUES (?, 0)", "${ItemSql.NEVER_SENT_PREFIX}${it.first}") }
    }
    val m = model(items, blocks, notRecorded)
    val pickedSet = picked.toSet()
    val ctx = "seed=$seed since=$since picked=$picked blocks=$blocks records=$recordRows queued=$queued fast=$fast\nitems=$items\ntxns=$txnsUnique"
    fun eq(what: String, want: Any, got: Any) {
      if (want != got) fail("$what: want $want, got $got\n$ctx")
    }

    // The queue: read (in queue order), fast-only, count, then the prune leaves exactly the rows the model keeps.
    val wantQueue = queued.filter { m.queue(m.byId(it)!!, since, pickedSet) }.sortedWith(compareBy({ 1000 - it }, { it }))
    eq("queued", wantQueue, ItemSql.queued(since, picked, 1000, false)!!.let { db.ids(it.sql, *it.array) })
    eq("queued fast", wantQueue.filter { it in fast }, ItemSql.queued(since, picked, 1000, true)!!.let { db.ids(it.sql, *it.array) })
    eq("queued limit", wantQueue.take(3), ItemSql.queued(since, picked, 3, false)!!.let { db.ids(it.sql, *it.array) })
    eq("count", wantQueue.size.toString(), ItemSql.queuedCount(since, picked)!!.let { db.rows(it.sql, *it.array).single().single()!! })
    eq("pruned", queued.size - wantQueue.size, ItemSql.queuePrune(since, picked)!!.let { db.run(it.sql, *it.array) })
    eq("queue left", wantQueue.sorted(), db.ids("SELECT item_id FROM ai_queue ORDER BY item_id"))
    saw("queue", wantQueue.size, queued.size - wantQueue.size)

    // The one-item read for a Deputy reply (a live REPLY suggestion on every item here).
    items.forEach { db.exec("INSERT INTO suggestions(kind, title, item_id, dedupe_key, state, created_at, updated_at, expires_at) VALUES ('REPLY', 't', ?, ?, 'WAITING', 0, 0, 99)", it.id, "d${it.id}") }
    for (i in items) {
      val want = if (m.queue(i, Long.MIN_VALUE, pickedSet)) listOf(i.id) else emptyList()
      eq("autopilotItem ${i.id}", want, ItemSql.autopilotItem(i.id, 50, picked).let { db.ids(it.sql, *it.array) })
    }
    for (i in items) {
      val want = if (i.pkg !in AutopilotAccess.NEVER_SHARE) 1 else 0
      eq("billPayee ${i.id}", want, ItemSql.billPayee(i.id).let { db.rows(it.sql, *it.array).size })
    }

    // Ask AI over a random range (picked chats never count), newest first.
    val from = r.int(60).toLong()
    val to = from + r.int(60)
    val askPkgs = if (r.chance(30)) listOf(r.pick(pkgs), r.pick(pkgs)).distinct() else emptyList()
    val wantAsk = items.filter { it.at in from..to && it.at >= since && m.neverSend(it) && (askPkgs.isEmpty() || it.pkg in askPkgs) }
      .sortedWith(compareByDescending<Item> { it.at }.thenByDescending { it.id }).map { "t${it.id}" }
    saw("ask", wantAsk.size, items.count { it.at in from..to } - wantAsk.size)
    eq("askItems", wantAsk, ItemSql.askItems(from, to, askPkgs, since, 1000).let { db.rows(it.sql, *it.array).map { row -> row[4] } })

    // Nexus's ask_ids and ask_items: Ask AI's filter, never Strongroom or Inflow, after the first-on time, paged by id.
    val afterId = r.int(10).toLong()
    val wantNexus = items.filter { it.id > afterId && it.at >= since && it.pkg !in AutopilotAccess.NEVER_SHARE && m.neverSend(it) }.map { it.id }
    saw("nexus", wantNexus.size, items.count { it.id > afterId } - wantNexus.size)
    eq("nexusAskIds", wantNexus, ItemSql.nexusAskIds(afterId, since, NexusShares.PAGE)!!.let { db.ids(it.sql, *it.array) })
    eq("nexusAskItems", wantNexus.take(2), ItemSql.nexusAskItems(afterId, since, 2)!!.let { db.ids(it.sql, *it.array) })

    // Ask AI's transactions: not own, in range, no kept-out source, no push source, no never-send tombstone.
    val wantTxns = txnsUnique.filter { t ->
      !t.own && t.at in from..to && t.sources.none { (id, _) -> m.byId(id)?.let { !m.neverSend(it) } ?: false } &&
        t.sources.none { "NOTIFICATION" in it.second.split(",") } && !(t.tomb && t.sources.isNotEmpty())
    }.sortedWith(compareByDescending<Txn> { it.at }.thenByDescending { it.id }).map { it.id }
    saw("askTxns", wantTxns.size, txnsUnique.count { it.at in from..to } - wantTxns.size)
    eq("askTxns", wantTxns, LedgerSql.askTxns(from, to, 1000).let { db.ids(it.sql, *it.array) })

    // Nexus's debits: money out, not own, at or after the time, paged by id.
    val wantDebits = txnsUnique.filter { it.out && !it.own && it.at >= from && it.id > afterId / 3 }.map { it.id }.sorted()
    eq("nexusDebits", wantDebits, LedgerSql.nexusDebits(afterId / 3, from, 1000).let { db.ids(it.sql, *it.array) })

    // The never-send tombstone: deleting an app's items leaves one for each kept-out source, then Ask AI still leaves its transaction out.
    val gone = r.pick(pkgs)
    val sourceOf = txnsUnique.flatMap { t -> t.sources.map { it.first } }.toSet()
    // INSERT OR IGNORE: a source that already has its tombstone counts no change.
    val tombed = txnsUnique.filter { it.tomb }.mapNotNull { it.sources.firstOrNull()?.first }.toSet()
    val wantTombs = items.filter { it.pkg == gone && it.id in sourceOf && it.id !in tombed && !m.neverSend(it) }.size
    saw("keepNeverSent", wantTombs, items.count { it.pkg == gone && it.id in sourceOf } - wantTombs)
    eq("keepNeverSent $gone", wantTombs, db.run(ItemSql.keepNeverSent("pkg = ?"), 7L, gone))
    db.exec("DELETE FROM items WHERE pkg = ?", gone)
    val stillOut = txnsUnique.filter { t -> t.sources.any { (id, _) -> m.byId(id)!!.let { it.pkg == gone && !m.neverSend(it) } } }.map { it.id }.toSet()
    val after = LedgerSql.askTxns(0, 1000, 1000).let { db.ids(it.sql, *it.array) }.toSet()
    eq("kept out after delete", emptySet<Long>(), after intersect stillOut)
  }
}
