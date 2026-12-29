package expo.modules.haloengine.android

import android.content.ContentValues
import android.content.Context
import android.database.Cursor
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import expo.modules.haloengine.core.Battery
import expo.modules.haloengine.core.Charge
import expo.modules.haloengine.core.ChargeBook
import java.time.LocalDate

/** Charges for 90 days and one line of totals a day for two years, on this phone only: no backup, not in the settings file, no share. */
class BatteryStore private constructor(ctx: Context) : SQLiteOpenHelper(ctx, "battery.db", null, 1), ChargeBook {
  /** Goes up when the person deletes the history, so the running watch starts over too. */
  @Volatile override var cleared = 0
    private set

  override fun onCreate(db: SQLiteDatabase) {
    db.execSQL(
      "CREATE TABLE charge (start INTEGER PRIMARY KEY, ended INTEGER, last_at INTEGER NOT NULL, from_pct INTEGER NOT NULL, to_pct INTEGER NOT NULL, " +
        "last_pct INTEGER NOT NULL, last_temp INTEGER NOT NULL, hottest INTEGER NOT NULL, full_ms INTEGER NOT NULL, hot_ms INTEGER NOT NULL, " +
        "base_pct INTEGER, base_mah REAL, top_pct INTEGER, top_mah REAL, last_mah REAL, moved INTEGER NOT NULL, unplug_told INTEGER NOT NULL, heat_told INTEGER NOT NULL, morning_told INTEGER NOT NULL)",
    )
    db.execSQL("CREATE TABLE day (day TEXT PRIMARY KEY, full_ms INTEGER NOT NULL, hot_ms INTEGER NOT NULL, points INTEGER NOT NULL)")
  }

  override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) = Unit

  override fun newest(): Charge? = charges(1).firstOrNull()

  fun charges(limit: Int): List<Charge> =
    readableDatabase.rawQuery("SELECT * FROM charge ORDER BY start DESC LIMIT $limit", null).use { c -> buildList { while (c.moveToNext()) add(row(c)) } }

  /** The charges and the day's growth in one go, so a Halo that dies in between loses all of it or none. */
  override fun save(charges: List<Charge>, grown: Battery.Step) {
    val today = LocalDate.now()
    val db = writableDatabase
    db.beginTransaction()
    try {
      for (c in charges) db.insertWithOnConflict("charge", null, values(c), SQLiteDatabase.CONFLICT_REPLACE)
      if (grown.fullMs > 0 || grown.hotMs > 0 || grown.points > 0) {
        db.execSQL("INSERT OR IGNORE INTO day VALUES (?, 0, 0, 0)", arrayOf<Any>("$today"))
        db.execSQL("UPDATE day SET full_ms = full_ms + ?, hot_ms = hot_ms + ?, points = points + ? WHERE day = ?", arrayOf<Any>(grown.fullMs, grown.hotMs, grown.points, "$today"))
      }
      if (charges.any { it.end != null }) prune()
      db.setTransactionSuccessful()
    } finally {
      db.endTransaction()
    }
  }

  /** Also called when the history is read: with the watch off no charge ends, and the old ones would stay. */
  fun prune() {
    writableDatabase.execSQL("DELETE FROM charge WHERE last_at < ?", arrayOf<Any>(System.currentTimeMillis() - KEEP_CHARGES_MS))
    writableDatabase.execSQL("DELETE FROM day WHERE day < ?", arrayOf<Any>("${LocalDate.now().minusYears(2)}"))
  }

  /** Hours full, hours hot and points charged since the first of this month. */
  fun month(today: LocalDate): Battery.Step =
    readableDatabase.rawQuery("SELECT TOTAL(full_ms), TOTAL(hot_ms), TOTAL(points) FROM day WHERE day >= ?", arrayOf("${today.withDayOfMonth(1)}")).use {
      it.moveToFirst()
      Battery.Step(fullMs = it.getLong(0), hotMs = it.getLong(1), points = it.getInt(2))
    }

  /** Never in the middle of a reading of the watch, which holds this store then and would write the old charge back. */
  @Synchronized
  fun clear() {
    val db = writableDatabase
    db.beginTransaction()
    try {
      db.delete("charge", null, null)
      db.delete("day", null, null)
      db.setTransactionSuccessful()
    } finally {
      db.endTransaction()
    }
    cleared++
  }

  private fun values(c: Charge) = ContentValues().apply {
    put("start", c.start)
    put("ended", c.end)
    put("last_at", c.lastAt)
    put("from_pct", c.from)
    put("to_pct", c.to)
    put("last_pct", c.lastPercent)
    put("last_temp", c.lastTemp)
    put("hottest", c.hottest)
    put("full_ms", c.fullMs)
    put("hot_ms", c.hotMs)
    put("base_pct", c.basePercent)
    put("base_mah", c.baseMah)
    put("top_pct", c.topPercent)
    put("top_mah", c.topMah)
    put("last_mah", c.lastMah)
    put("moved", c.moved)
    put("unplug_told", c.unplugTold)
    put("heat_told", c.heatTold)
    put("morning_told", c.morningTold)
  }

  private fun row(c: Cursor): Charge {
    fun at(name: String) = c.getColumnIndexOrThrow(name)
    fun long(name: String) = c.getLong(at(name))
    fun int(name: String) = c.getInt(at(name))
    fun <T> orNull(name: String, read: (Int) -> T): T? = at(name).let { if (c.isNull(it)) null else read(it) }
    return Charge(
      start = long("start"),
      end = orNull("ended", c::getLong),
      lastAt = long("last_at"),
      from = int("from_pct"),
      to = int("to_pct"),
      lastPercent = int("last_pct"),
      lastTemp = int("last_temp"),
      hottest = int("hottest"),
      fullMs = long("full_ms"),
      hotMs = long("hot_ms"),
      basePercent = orNull("base_pct", c::getInt),
      baseMah = orNull("base_mah", c::getDouble),
      topPercent = orNull("top_pct", c::getInt),
      topMah = orNull("top_mah", c::getDouble),
      lastMah = orNull("last_mah", c::getDouble),
      moved = int("moved") != 0,
      unplugTold = int("unplug_told") != 0,
      heatTold = int("heat_told") != 0,
      morningTold = int("morning_told") != 0,
    )
  }

  companion object {
    private const val KEEP_CHARGES_MS = 90L * 24 * 60 * 60_000
    @Volatile private var instance: BatteryStore? = null

    fun get(ctx: Context): BatteryStore = instance ?: synchronized(this) { instance ?: BatteryStore(ctx.applicationContext).also { instance = it } }
  }
}
