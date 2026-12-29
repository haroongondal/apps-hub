package expo.modules.inflowcore.android

import expo.modules.inflowcore.core.Categories
import expo.modules.inflowcore.core.LegacyAction
import expo.modules.inflowcore.core.LegacyRepair
import expo.modules.inflowcore.core.LegacyRow

/** What the upgrade needs from the database: SQLCipher's SQLiteDatabase on the phone, JDBC SQLite in the JVM tests. */
interface SchemaDb {
  var version: Int
  fun exec(sql: String, args: Array<Any?> = emptyArray())
  /** Each row's values: an integer as Long, text as String, null as null. */
  fun query(sql: String, args: Array<String>): List<List<Any?>>
}

/**
 * The steps SqlItemStore.ensureSchema runs, in order, from the file's version to [SCHEMA_VERSION]. Pure: no Android. The caller holds
 * the transaction, so a failure at any step leaves the file at its old version with nothing changed, and the next open runs them all again.
 */
object InflowMigration {
  const val SCHEMA_VERSION = 16

  // Runs after SCHEMA_V6, in its transaction: the old names become the new ones (money out), and a money-in txn holding a name that is not a money-in category is cleared to be categorised again.
  internal const val V6_RENAME = "UPDATE txns SET category = ? WHERE category = ? AND direction = 'OUT'"
  internal val V6_CLEAR_IN = "UPDATE txns SET category = NULL WHERE direction = 'IN' AND category IS NOT NULL AND category NOT IN (${Categories.IN.joinToString { "?" }})"

  fun upgrade(db: SchemaDb) {
    if (db.version < 1) InflowSchema.SCHEMA_V1.forEach { db.exec(it) }
    if (db.version < 2) InflowSchema.SCHEMA_V2.forEach { db.exec(it) }
    if (db.version < 3) InflowSchema.SCHEMA_V3.forEach { db.exec(it) }
    if (db.version < 4) InflowSchema.SCHEMA_V4.forEach { db.exec(it) }
    if (db.version < 5) {
      InflowSchema.SCHEMA_V5.forEach { db.exec(it) }
      repairLegacyWhatsapp(db)
    }
    if (db.version < 6) {
      InflowSchema.SCHEMA_V6.forEach { db.exec(it) }
      migrateCategories(db)
    }
    if (db.version < 7) InflowSchema.SCHEMA_V7.forEach { db.exec(it) }
    if (db.version < 8) InflowSchema.SCHEMA_V8.forEach { db.exec(it) }
    if (db.version < 9) InflowSchema.SCHEMA_V9.forEach { db.exec(it) }
    if (db.version < 10) InflowSchema.SCHEMA_V10.forEach { db.exec(it) }
    if (db.version < 11) InflowSchema.SCHEMA_V11.forEach { db.exec(it) }
    if (db.version < 12) InflowSchema.SCHEMA_V12.forEach { db.exec(it) }
    if (db.version < 13) InflowSchema.SCHEMA_V13.forEach { db.exec(it) }
    if (db.version < 14) InflowSchema.SCHEMA_V14.forEach { db.exec(it) }
    if (db.version < 15) InflowSchema.SCHEMA_V15.forEach { db.exec(it) }
    if (db.version < 16) InflowSchema.SCHEMA_V16.forEach { db.exec(it) }
    db.version = SCHEMA_VERSION
  }

  private fun migrateCategories(db: SchemaDb) {
    for ((old, new) in Categories.RENAMED) db.exec(V6_RENAME, arrayOf(new, old))
    db.exec(V6_CLEAR_IN, Categories.IN.toTypedArray<Any?>())
  }

  // Carries out LegacyRepair.plan inside the v5 transaction. A delete only ever follows a plan that names an identical twin;
  // an item that is a ledger source or has to-dos is never deleted (the plan knows via LegacyRow.inUse), and a move whose new hash is taken is skipped (UPDATE OR IGNORE).
  private fun repairLegacyWhatsapp(db: SchemaDb) {
    val rows = db.query(
      "SELECT id, pkg, sender, conversation_key, conversation, title, text, posted_at, captured_at, " +
        "EXISTS(SELECT 1 FROM txn_sources s WHERE s.item_id = items.id) OR EXISTS(SELECT 1 FROM todos t WHERE t.item_id = items.id) " +
        "FROM items WHERE pkg = ?",
      arrayOf(LegacyRepair.PKG),
    ).map { r ->
      LegacyRow(
        r[0] as Long, r[1] as String, r[2] as String?, r[3] as String?, r[4] as String?, r[5] as String?, r[6] as String,
        r[7] as Long, r[8] as Long, (r[9] as Long) != 0L,
      )
    }
    for (a in LegacyRepair.plan(rows)) {
      when (a) {
        is LegacyAction.Move -> db.exec(
          "UPDATE OR IGNORE items SET conversation = ?, conversation_key = ?, hash = ?, search = ? WHERE id = ?",
          arrayOf(a.conversation, a.conversationKey, a.hash, a.search, a.id),
        )
        is LegacyAction.Delete -> {
          for (table in listOf("ai_results", "ai_queue", "todos")) db.exec("DELETE FROM $table WHERE item_id = ?", arrayOf(a.id))
          db.exec("DELETE FROM items WHERE id = ?", arrayOf(a.id))
        }
      }
    }
  }
}
