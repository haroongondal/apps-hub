package expo.modules.inflowcore.android

import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** Home's Important, run against real SQLite: security alerts have at most 4 of its places, the rest are counted and listed, and none hides a bill. */
class HomeImportantTest {
  private val db = SqliteDb.open()
  private val day = 86_400_000L
  private val now = 100 * day

  @After fun close() = db.close()

  private fun high(id: Long, daysAgo: Long, kind: String, summary: String) {
    val at = now - daysAgo * day
    db.exec("INSERT INTO items(id, hash, pkg, app_label, sender, text, posted_at, captured_at, search) VALUES (?, ?, 'com.google.android.gm', 'App', 'Example', 'text', ?, ?, '')", id, "h$id", at, at)
    db.exec("INSERT INTO ai_results(item_id, kind, summary, importance, at) VALUES (?, ?, ?, 'high', 0)", id, kind, summary)
  }

  private fun alerts(limit: Int = SqlItemStore.HOME_ALERTS) = db.ids(SqlItemStore.HOME_ALERTS_SQL, now, limit)
  private fun others(limit: Int) = db.ids(SqlItemStore.HOME_IMPORTANT_SQL, now, now - 7 * day, now - 2 * day, now, now, limit)

  @Test fun nineOldLogInNoticesLeaveRoomForTodaysBill() {
    for (i in 1L..9L) high(i, 10 + i, "account_alert", "New login to your account")
    high(20, 0, "bill", "Your bill is due")
    for (i in 21L..27L) high(i, 1, "message", "Please call back")
    assertEquals(4, SqlItemStore.HOME_ALERTS)
    assertEquals("newest first", listOf(1L, 2L, 3L, 4L), alerts())
    assertEquals(listOf(20L, 27L, 26L, 25L), others(SqlItemStore.HOME_IMPORTANT - 4))
    assertEquals("9", db.rows(SqlItemStore.ALERTS_COUNT_SQL, now).single().single())
    // Marked done, the next one moves up and nothing is lost.
    db.exec("INSERT INTO tombstones VALUES ('${ItemSql.HANDLED_PREFIX}' || 1, 0)")
    assertEquals(listOf(2L, 3L, 4L, 5L), alerts())
    assertEquals("8", db.rows(SqlItemStore.ALERTS_COUNT_SQL, now).single().single())
  }

  @Test fun theListBehindTheRowIsTheSameAlerts() {
    val store = java.io.File("src/main/java/expo/modules/inflowcore/android/SqlItemStore.kt").readText()
    assertTrue(store.contains("\"alerts\" -> where += ALERTS"))
    for (sql in listOf(SqlItemStore.HOME_ALERTS_SQL, SqlItemStore.ALERTS_COUNT_SQL)) assertTrue(sql.contains(SqlItemStore.ALERTS))
  }
}
