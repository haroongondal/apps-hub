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

  private fun bind(sql: String, vararg args: Any): String = args.fold(sql) { s, a -> s.replaceFirst("?", if (a is String) "'$a'" else a.toString()) }
    .also { assertFalse("unbound parameter in $it", it.contains("?")) }

  private fun rows(script: String): List<String> {
    assumeTrue("sqlite3 not found", sqlite != null)
    val p = ProcessBuilder(sqlite, "-bail", "-batch", "-separator", "|", ":memory:").redirectErrorStream(true).start()
    p.outputStream.use { it.write("$schema$script\n".toByteArray()) }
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
}
