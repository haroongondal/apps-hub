package expo.modules.inflowcore.android

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assume.assumeTrue
import org.junit.Test

// No JVM SQLite (R32), so the v11 receipt link SQL runs in the sqlite3 command line over the real schema (v1 to v11); skipped where no sqlite3 exists.
class ReceiptLinkSqlTest {
  private val sqlite = listOf("/usr/bin/sqlite3", "/opt/homebrew/bin/sqlite3").firstOrNull { File(it).canExecute() }
  private val schema = listOf(
    SqlItemStore.SCHEMA_V1, SqlItemStore.SCHEMA_V2, SqlItemStore.SCHEMA_V3, SqlItemStore.SCHEMA_V4, SqlItemStore.SCHEMA_V5, SqlItemStore.SCHEMA_V6,
    SqlItemStore.SCHEMA_V7, SqlItemStore.SCHEMA_V8, SqlItemStore.SCHEMA_V9, SqlItemStore.SCHEMA_V10, SqlItemStore.SCHEMA_V11,
  ).flatten().joinToString("") { "$it;\n" }

  private val v10 = listOf(
    SqlItemStore.SCHEMA_V1, SqlItemStore.SCHEMA_V2, SqlItemStore.SCHEMA_V3, SqlItemStore.SCHEMA_V4, SqlItemStore.SCHEMA_V5, SqlItemStore.SCHEMA_V6,
    SqlItemStore.SCHEMA_V7, SqlItemStore.SCHEMA_V8, SqlItemStore.SCHEMA_V9, SqlItemStore.SCHEMA_V10,
  ).flatten().joinToString("") { "$it;\n" }

  private fun bind(sql: String, vararg args: Any): String = args.fold(sql) { s, a -> s.replaceFirst("?", if (a is String) "'$a'" else a.toString()) }
    .also { assertFalse("unbound parameter in $it", it.contains("?")) }

  private fun rows(script: String, base: String = schema): List<String> {
    assumeTrue("sqlite3 not found", sqlite != null)
    val p = ProcessBuilder(sqlite, "-bail", "-batch", "-separator", "|", ":memory:").redirectErrorStream(true).start()
    p.outputStream.use { it.write("$base$script\n".toByteArray()) }
    val out = p.inputStream.bufferedReader().readText()
    assertEquals(out, 0, p.waitFor())
    return out.lines().filter { it.isNotEmpty() }
  }

  private val txn = "INSERT INTO txns(id, direction, amount_minor, currency, account, at) VALUES (5, 'OUT', 125000, 'PKR', 'Meezan 1234', 1);\n"

  @Test fun v11AddsOneTableKeyedByTheTransaction() {
    assertEquals(listOf("CREATE TABLE receipt_links(txn_id INTEGER PRIMARY KEY, nexus_item TEXT NOT NULL, linked_at INTEGER NOT NULL)"), SqlItemStore.SCHEMA_V11)
  }

  @Test fun aSecondLinkReplacesTheFirstAndRemoveDeletesIt() {
    val out = rows(
      txn +
        bind(SqlReceiptLinkStore.PUT, 5, "aaaaaaaaaaaaaaaa", 1) + ";\n" +
        bind(SqlReceiptLinkStore.PUT, 5, "bbbbbbbbbbbbbbbb", 2) + ";\n" +
        bind(SqlReceiptLinkStore.GET, 5) + ";\n" +
        bind(SqlReceiptLinkStore.DELETE, 5) + ";\n" +
        "SELECT COUNT(*) FROM receipt_links;",
    )
    assertEquals(listOf("5|bbbbbbbbbbbbbbbb|2", "0"), out)
  }

  // A txns id can come back (no AUTOINCREMENT), so deleting a transaction must take its link: the statements SqlLedgerStore.deleteTxn runs.
  @Test fun deletingTheTransactionDeletesItsLinkSoAReusedIdHasNone() {
    val out = rows(
      txn + bind(SqlReceiptLinkStore.PUT, 5, "aaaaaaaaaaaaaaaa", 1) + ";\n" +
        bind("DELETE FROM txn_sources WHERE txn_id = ?", 5) + ";\n" + bind(SqlReceiptLinkStore.DELETE, 5) + ";\n" + bind("DELETE FROM txns WHERE id = ?", 5) + ";\n" +
        txn + bind(SqlReceiptLinkStore.GET, 5) + ";\nSELECT COUNT(*) FROM receipt_links;",
    )
    assertEquals(listOf("0"), out)
  }

  // The upgrade ensureSchema runs on a phone with a v10 archive: v11 adds the empty table and every saved row stays.
  @Test fun aV10ArchiveWithRowsUpgradesToV11AndKeepsThem() {
    val rowsV10 = txn +
      "INSERT INTO items(id, hash, pkg, app_label, text, posted_at, captured_at, search) VALUES (1, 'h1', 'p', 'App', 'Paid 1,250', 1, 1, '');\n" +
      "INSERT INTO txn_sources(txn_id, item_id, channel, at) VALUES (5, 1, 'SMS', 1);\n" +
      "INSERT INTO medicines(name, dose, times, days, start_day, created_at) VALUES ('m', '1', '08:00', '1', '2026-11-01', 1);\n" +
      "PRAGMA user_version = 10;\n"
    val upgrade = SqlItemStore.SCHEMA_V11.joinToString("") { "$it;\n" } + "PRAGMA user_version = 11;\n"
    val out = rows(
      rowsV10 + upgrade +
        "SELECT (SELECT COUNT(*) FROM items) || '|' || (SELECT COUNT(*) FROM txns) || '|' || (SELECT COUNT(*) FROM txn_sources) || '|' || (SELECT COUNT(*) FROM medicines) || '|' || (SELECT COUNT(*) FROM receipt_links);\n" +
        bind(SqlReceiptLinkStore.PUT, 5, "aaaaaaaaaaaaaaaa", 1) + ";\n" + bind(SqlReceiptLinkStore.GET, 5) + ";\nPRAGMA user_version;",
      base = v10,
    )
    assertEquals(listOf("1|1|1|1|0", "5|aaaaaaaaaaaaaaaa|1", "11"), out)
  }
}
