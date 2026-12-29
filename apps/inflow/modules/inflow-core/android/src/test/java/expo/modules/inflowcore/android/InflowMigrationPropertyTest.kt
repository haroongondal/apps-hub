package expo.modules.inflowcore.android

import expo.modules.inflowcore.core.Categories
import expo.modules.inflowcore.core.LegacyRepair
import expo.modules.inflowcore.core.NotificationParser
import expo.modules.inflowcore.core.senderKey
import java.sql.Connection
import java.sql.DriverManager
import java.sql.SQLException
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Test

/**
 * Inflow's archive upgraded from every older version (0 to 15) with random rows in every table that version had, through the real
 * InflowMigration (the SQL lists plus the v5 WhatsApp repair and the v6 category step) on SQLite (JDBC; SQLCipher is SQLite plus
 * encryption and is out of scope). Each case also fails the upgrade after a random number of statements, as a kill or a full disk
 * would, and checks that the file is exactly as it was and that the next open ends where an uninterrupted one does.
 * Invariants: no row lost or duplicated (bar the documented v5 twin), every flag and switch (OTP expiry, AI blocks, recording,
 * keep-days, meta switches, by_ai, own) keeps its value, the only changes are the documented ones, and new columns read their defaults.
 */
class InflowMigrationPropertyTest {
  private val youKey = senderKey(LegacyRepair.PKG, NotificationParser.YOU)
  private var deletedSeen = 0
  private var movedSeen = 0
  private var renamedSeen = 0

  private class Rng(seed: Long) {
    private var s = seed
    fun next(): Long { s += -0x61c8864680b583ebL; var z = s; z = (z xor (z ushr 30)) * -0x40a7b892e31b1a47L; z = (z xor (z ushr 27)) * -0x6b2fb644ecceee15L; return z xor (z ushr 31) }
    fun int(n: Int) = ((next() ushr 1) % n).toInt()
    fun chance(p: Double) = (next() ushr 11) * (1.0 / (1L shl 53)) < p
    fun <T> pick(xs: List<T>) = xs[int(xs.size)]
  }

  private class Failed : RuntimeException("injected failure")

  /** JDBC port; throws after [failAfter] statements (the version write counts as one). */
  private class JdbcDb(val conn: Connection, var failAfter: Int = Int.MAX_VALUE) : SchemaDb {
    var statements = 0
    private fun tick() { if (statements++ >= failAfter) throw Failed() }
    override var version: Int
      get() = conn.createStatement().use { it.executeQuery("PRAGMA user_version").use { r -> r.next(); r.getInt(1) } }
      set(v) { tick(); conn.createStatement().use { it.execute("PRAGMA user_version = $v") } }
    override fun exec(sql: String, args: Array<Any?>) {
      tick()
      conn.prepareStatement(sql).use { st -> args.forEachIndexed { i, a -> st.setObject(i + 1, a) }; st.execute() }
    }
    override fun query(sql: String, args: Array<String>): List<List<Any?>> = conn.prepareStatement(sql).use { st ->
      args.forEachIndexed { i, a -> st.setString(i + 1, a) }
      st.executeQuery().use { rs -> buildList { while (rs.next()) add((1..rs.metaData.columnCount).map { norm(rs.getObject(it)) }) } }
    }
  }

  companion object {
    fun norm(v: Any?): Any? = if (v is Int) v.toLong() else v
  }

  private fun connect(): Connection {
    val c = try { DriverManager.getConnection("jdbc:sqlite::memory:") } catch (_: SQLException) { null }
    assumeTrue("needs the JDBC SQLite driver (tools/jvmcheck)", c != null)
    return c!!
  }

  private val schemas = listOf(
    InflowSchema.SCHEMA_V1, InflowSchema.SCHEMA_V2, InflowSchema.SCHEMA_V3, InflowSchema.SCHEMA_V4, InflowSchema.SCHEMA_V5, InflowSchema.SCHEMA_V6,
    InflowSchema.SCHEMA_V7, InflowSchema.SCHEMA_V8, InflowSchema.SCHEMA_V9, InflowSchema.SCHEMA_V10, InflowSchema.SCHEMA_V11, InflowSchema.SCHEMA_V12,
    InflowSchema.SCHEMA_V13, InflowSchema.SCHEMA_V14, InflowSchema.SCHEMA_V15,
    InflowSchema.SCHEMA_V16,
  )

  private fun tables(c: Connection): List<String> = c.createStatement().use { st ->
    st.executeQuery("SELECT name FROM sqlite_master WHERE type = 'table' AND name <> 'sqlite_sequence' ORDER BY name").use { r -> buildList { while (r.next()) add(r.getString(1)) } }
  }

  private data class Col(val name: String, val type: String, val notNull: Boolean, val pk: Boolean)

  private fun cols(c: Connection, t: String): List<Col> = c.createStatement().use { st ->
    st.executeQuery("PRAGMA table_info($t)").use { r -> buildList { while (r.next()) add(Col(r.getString(2), r.getString(3).uppercase(), r.getInt(4) != 0, r.getInt(6) != 0)) } }
  }

  private fun rows(c: Connection, t: String): List<Map<String, Any?>> = c.createStatement().use { st ->
    st.executeQuery("SELECT * FROM $t").use { rs ->
      val n = rs.metaData.columnCount
      buildList { while (rs.next()) add((1..n).associate { rs.metaData.getColumnName(it) to norm(rs.getObject(it)) }) }
    }
  }

  /** Everything that matters in the file: its version, every table's schema and rows (sorted), and the AUTOINCREMENT counters. */
  private fun dump(c: Connection): String = buildString {
    append("v=").append(JdbcDb(c).version).append('\n')
    c.createStatement().use { st ->
      st.executeQuery("SELECT type, name, sql FROM sqlite_master ORDER BY type, name").use { r -> while (r.next()) append(r.getString(1), ' ', r.getString(2), ' ', r.getString(3), '\n') }
    }
    for (t in tables(c) + listOf("sqlite_sequence").filter { s -> c.createStatement().use { it.executeQuery("SELECT 1 FROM sqlite_master WHERE name = '$s'").next() } }) {
      append(t).append(rows(c, t).map { it.toSortedMap().toString() }.sorted()).append('\n')
    }
  }

  private val texts = listOf("PKR 1,250.00 debited from A/C **1234", "کھانا کھا لیا؟ 🍲", "Your code is 482913", "it's \"quoted\"", "", "ok", "Hi\nthere")
  private val senders = listOf("Ammi", "MEEZAN", NotificationParser.YOU, "Bilal", "امی")
  private val pkgs = listOf(LegacyRepair.PKG, LegacyRepair.PKG, "com.google.android.apps.messaging", "com.google.android.gm", "com.slack")
  private val categories = Categories.RENAMED.keys.toList() + Categories.RENAMED.values + Categories.IN + Categories.OUT + listOf("Mystery", "")
  private val metaKeys = listOf("aiSince", "nexusAsk", "nexusDebits", "briefingShare", "healthInAsk", "healthInBriefing", "digest", "widgetPrivate", "aiHubWorked", "searchRefoldCursor", "autopilot")

  private fun value(r: Rng, table: String, col: Col): Any? {
    if (!col.notNull && !col.pk && r.chance(0.25)) return null
    val n = col.name
    return when {
      n == "pkg" -> r.pick(pkgs)
      n == "sender" -> r.pick(senders)
      n == "sender_key" -> senderKey(r.pick(pkgs), r.pick(senders))
      n == "conversation_key" -> if (r.chance(0.4)) youKey else senderKey(LegacyRepair.PKG, r.pick(senders))
      n == "conversation" || n == "title" || n == "app_label" || n == "label" || n == "name" -> r.pick(senders)
      n == "text" || n == "summary" || n == "note" || n == "message" || n == "email_text" || n == "counterparty" || n == "tags" -> r.pick(texts)
      n == "direction" -> r.pick(listOf("IN", "OUT"))
      n == "category" -> r.pick(categories)
      n == "k" && table == "meta" -> r.pick(metaKeys)
      n == "v" && table == "meta" -> r.pick(listOf("true", "false", "0", "1764000000000", ""))
      n == "posted_at" || n == "captured_at" -> 1_764_000_000_000L + r.int(4) * 60_000L
      n == "item_id" || n == "txn_id" || n == "medicine_id" -> 1L + r.int(30)
      n == "id" -> 1L + r.int(60)
      n in setOf("record", "deleted_by_sender", "own", "own_set", "by_ai", "done", "partial", "active", "fast", "category_set", "promo", "asked", "by_rule", "unsure") -> r.int(2).toLong()
      col.type.startsWith("INTEGER") -> r.next() % 2_000_000_000_000L
      col.type.startsWith("REAL") -> r.int(10_000) / 100.0
      else -> r.pick(texts) + r.int(1000)
    }
  }

  /** A file at [version] with random rows in every table it has; the same seed builds the same file. */
  private fun oldFile(seed: Long, version: Int): Connection {
    val c = connect()
    val r = Rng(seed)
    for (v in 1..version) schemas[v - 1].forEach { sql -> c.createStatement().use { it.execute(sql) } }
    c.createStatement().use { it.execute("PRAGMA user_version = $version") }
    for (t in tables(c)) {
      val cs = cols(c, t)
      repeat(r.int(if (t == "items" || t == "txns") 40 else 12)) {
        val vals = cs.map { value(r, t, it) }.toMutableList()
        if (t == "items") {
          // As capture writes them: each key comes from its name (null with it), and a WhatsApp chat the owner replied in is "You".
          fun at(n: String) = cs.indexOfFirst { it.name == n }
          val pkg = vals[at("pkg")] as String
          val conv = if (r.chance(0.2)) null else if (pkg == LegacyRepair.PKG && r.chance(0.4)) NotificationParser.YOU else r.pick(senders)
          vals[at("conversation")] = conv
          vals[at("conversation_key")] = conv?.let { senderKey(pkg, it) }
          vals[at("sender_key")] = (vals[at("sender")] as String?)?.let { senderKey(pkg, it) }
        }
        c.prepareStatement("INSERT OR IGNORE INTO $t(${cs.joinToString { it.name }}) VALUES (${cs.joinToString { "?" }})").use { st ->
          vals.forEachIndexed { i, a -> st.setObject(i + 1, a) }; st.executeUpdate()
        }
      }
    }
    // A second copy of some WhatsApp rows (same sender, time and text) under a fresh hash: the twins the v5 repair looks for.
    if (version in 1..4) {
      val wa = rows(c, "items").filter { it["pkg"] == LegacyRepair.PKG }
      for ((i, row) in wa.withIndex()) if (r.chance(0.3)) {
        val copy = row.toMutableMap(); copy.remove("id"); copy["hash"] = "twin-$i"; copy.remove("sms_hash"); copy.remove("email_hash"); copy["conversation_key"] = if (r.chance(0.5)) youKey else row["conversation_key"]
        c.prepareStatement("INSERT INTO items(${copy.keys.joinToString()}) VALUES (${copy.keys.joinToString { "?" }})").use { st ->
          copy.values.forEachIndexed { k, a -> st.setObject(k + 1, a) }; st.executeUpdate()
        }
      }
    }
    return c
  }

  /** ensureSchema on the JVM: the whole upgrade in one transaction; a failure rolls it all back. */
  private fun ensure(c: Connection, failAfter: Int = Int.MAX_VALUE): Int {
    val db = JdbcDb(c, failAfter)
    if (db.version >= InflowMigration.SCHEMA_VERSION) return 0
    c.autoCommit = false
    try {
      InflowMigration.upgrade(db)
      c.commit()
    } catch (e: Failed) {
      c.rollback()
      throw e
    } finally {
      c.autoCommit = true
    }
    return db.statements
  }

  private fun expectCategory(direction: Any?, category: Any?): Any? = when {
    direction == "OUT" && category in Categories.RENAMED -> Categories.RENAMED[category]
    direction == "IN" && category != null && category !in Categories.IN -> null
    else -> category
  }

  private fun checkUpgrade(seed: Long, from: Int, before: Map<String, List<Map<String, Any?>>>, c: Connection) {
    val why = "seed $seed from v$from"
    assertEquals(why, InflowMigration.SCHEMA_VERSION, JdbcDb(c).version)
    val after = tables(c).associateWith { rows(c, it) }
    // Every table a new install has, and nothing else.
    val fresh = connect().also { f -> InflowSchema.ALL_SCHEMA.forEach { sql -> f.createStatement().use { it.execute(sql) } } }
    assertEquals(why, tables(fresh), tables(c))
    for (t in tables(c)) assertEquals("$why: columns of $t", cols(fresh, t), cols(c, t))
    fresh.close()

    val items = after["items"].orEmpty().associateBy { it["id"] }
    val deleted = before["items"].orEmpty().map { it["id"] }.filter { it !in items }.toSet()
    for (t in before.keys) {
      val old = before.getValue(t)
      val now = after.getValue(t)
      val keep = old.first().keys
      fun proj(row: Map<String, Any?>) = row.filterKeys { it in keep }
      when (t) {
        "items" -> {
          assertEquals("$why: items", old.size - deleted.size, now.size)
          for (o in old) {
            val id = o["id"]
            val n = items[id]
            if (n == null) {
              // Only a WhatsApp row filed under "You" with nothing pointing at it goes, and only while an identical copy stays.
              assertTrue("$why: item $id deleted", from < 5 && o["pkg"] == LegacyRepair.PKG && o["conversation_key"] == youKey && o["sender"] != null)
              val inUse = before["txn_sources"].orEmpty().any { it["item_id"] == id } || before["todos"].orEmpty().any { it["item_id"] == id }
              assertTrue("$why: item $id in use was deleted", !inUse)
              deletedSeen++
              assertTrue("$why: item $id deleted with no copy kept", now.any { it["pkg"] == o["pkg"] && it["sender"] == o["sender"] && it["posted_at"] == o["posted_at"] && it["text"] == o["text"] })
              continue
            }
            val moved = setOf("conversation", "conversation_key", "hash", "search")
            val mayMove = from < 5 && o["pkg"] == LegacyRepair.PKG && o["conversation_key"] == youKey
            if (n["conversation_key"] != o["conversation_key"]) movedSeen++
            assertEquals("$why: item $id", proj(o).filterKeys { !mayMove || it !in moved }, proj(n).filterKeys { !mayMove || it !in moved })
            for ((k, d) in mapOf("sms_hash" to null, "email_hash" to null, "email_text" to null)) if (k !in keep) assertEquals("$why: item $id $k", d, n[k])
          }
        }
        "txns" -> {
          assertEquals("$why: txns", old.size, now.size)
          val byId = now.associateBy { it["id"] }
          for (o in old) {
            val n = byId.getValue(o["id"])
            val exp = proj(o).toMutableMap()
            if (from < 6 && "category" in keep) exp["category"] = expectCategory(o["direction"], o["category"])
            if (exp["category"] != o["category"]) renamedSeen++
            assertEquals("$why: txn ${o["id"]}", exp, proj(n))
            for ((k, d) in mapOf("category" to null, "label" to null, "by_ai" to 0L, "category_set" to 0L, "category_tries" to 0L, "asked" to 0L, "by_rule" to 0L, "rule_words" to null)) if (k !in keep) assertEquals("$why: txn $k", d, n[k])
          }
        }
        "meta" -> {
          val exp = old.associate { it["k"] to it["v"] }.toMutableMap()
          if (from < 12) exp["searchRefoldCursor"] = "0"
          assertEquals("$why: meta", exp, now.associate { it["k"] to it["v"] })
        }
        // v15: every remembered person is a rule for payments to that name, and stays in the old table for an older build.
        "person_rules" -> {
          assertEquals("$why: person_rules", old.map { proj(it).toSortedMap().toString() }.sorted(), now.map { proj(it).toSortedMap().toString() }.sorted())
          if (from < 15) assertEquals(
            "$why: category_rules", old.map { listOf("name", it["person"], "OUT", it["category"], it["since"]).toString() }.sorted(),
            after.getValue("category_rules").map { listOf(it["kind"], it["pattern"], it["direction"], it["category"], it["since"]).toString() }.sorted(),
          )
        }
        else -> {
          val gone = if (t in setOf("ai_results", "ai_queue", "todos")) old.filter { it["item_id"] in deleted } else emptyList()
          assertEquals("$why: $t", (old - gone.toSet()).map { proj(it).toSortedMap().toString() }.sorted(), now.map { proj(it).toSortedMap().toString() }.sorted())
          if (t == "ai_queue" && "fast" !in keep) assertTrue("$why: ai_queue.fast", now.all { it["fast"] == 0L })
        }
      }
    }
  }

  @Test
  fun everyOlderVersionUpgradesWithEveryRowAndFlagKept() {
    var cases = 0
    for (seed in 1L..180L) {
      val from = (seed % InflowMigration.SCHEMA_VERSION).toInt()
      val c = oldFile(seed, from)
      val before = tables(c).associateWith { rows(c, it) }.filterValues { it.isNotEmpty() }
      ensure(c)
      checkUpgrade(seed, from, before, c)
      // A second open changes nothing.
      val once = dump(c)
      ensure(c)
      assertEquals("seed $seed: a second open changed the file", once, dump(c))
      c.close()
      cases++
    }
    assertEquals(180, cases)
    // The documented changes did happen in these files, so the checks above saw them.
    assertTrue("deleted $deletedSeen, moved $movedSeen, renamed or cleared $renamedSeen", deletedSeen > 20 && movedSeen > 20 && renamedSeen > 20)
  }

  @Test
  fun anUpgradeStoppedAtAnyStatementLeavesTheFileAsItWasAndTheNextOpenFinishesIt() {
    for (seed in 1001L..1120L) {
      val from = (seed % InflowMigration.SCHEMA_VERSION).toInt()
      val clean = oldFile(seed, from).also { ensure(it) }
      val total = oldFile(seed, from).let { c -> ensure(c).also { c.close() } }
      val c = oldFile(seed, from)
      val original = dump(c)
      val stopAt = Rng(seed * 31).int(total)
      try {
        ensure(c, failAfter = stopAt)
        throw AssertionError("seed $seed: the failure at statement $stopAt of $total was not raised")
      } catch (_: Failed) {
      }
      assertEquals("seed $seed from v$from: stopped at statement $stopAt of $total, the file changed", original, dump(c))
      ensure(c)
      assertEquals("seed $seed from v$from: after a stop at $stopAt, the next open ends elsewhere", dump(clean), dump(c))
      c.close(); clean.close()
    }
  }
}
