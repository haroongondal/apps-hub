package expo.modules.clipboardcore.android

import android.content.ClipData
import android.content.ClipDescription
import android.content.ContentResolver
import android.content.ContentValues
import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import expo.modules.clipboardcore.core.CaptureGate
import expo.modules.clipboardcore.core.CapturePolicy
import expo.modules.clipboardcore.core.ClipLinks
import expo.modules.clipboardcore.core.ClipKind
import expo.modules.clipboardcore.core.ClipSearch
import expo.modules.clipboardcore.core.Expiry
import expo.modules.clipboardcore.core.SharedText

private const val STRONGROOM = "com.haroon.strongroom"
private const val DISMISSED = "dismissed_fingerprint"
private const val RETENTION = "retention_days"
private const val NEXUS_PINNED = "nexus_reads_pinned"
private const val LAST_SEEN = "last_seen_at"
private const val PAUSED_UNTIL = "paused_until"
private const val NEVER_APPS = "never_save_apps"

data class Clip(
  val id: Long,
  val at: Long,
  val kind: String,
  val text: String?,
  val mime: String?,
  val source: String?,
  val via: String,
  val grabMs: Long?,
  val pinned: Boolean,
) {
  fun toMap() = mapOf(
    "id" to id, "at" to at, "kind" to kind, "text" to text, "mime" to mime,
    "source" to source, "via" to via, "grabMs" to grabMs, "pinned" to pinned,
  )
}

class ClipStore private constructor(context: Context) : SQLiteOpenHelper(context, "clips.db", null, 2) {
  @Volatile private var lastFingerprint: Int? = null
  private val prefs = context.getSharedPreferences("clip_store", Context.MODE_PRIVATE)

  override fun onCreate(db: SQLiteDatabase) {
    db.execSQL(
      "CREATE TABLE clips (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, kind TEXT NOT NULL, " +
        "text TEXT, mime TEXT, source TEXT, via TEXT NOT NULL, grab_ms INTEGER, pinned INTEGER NOT NULL DEFAULT 0, pinned_at INTEGER)",
    )
  }

  // Version 2 adds pinned_at; clips pinned before it count as pinned when they were saved.
  override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) {
    if (oldVersion < 2) {
      db.execSQL("ALTER TABLE clips ADD COLUMN pinned_at INTEGER")
      db.execSQL("UPDATE clips SET pinned_at = at WHERE pinned = 1")
    }
  }

  fun capture(resolver: ContentResolver, clip: ClipData?, source: String?, via: String, grabMs: Long?): Boolean {
    // Before any read of the clip's text: a pause or a never-save app stores nothing.
    if (clip == null || clip.itemCount == 0 || source == STRONGROOM || !mayCapture(source)) return false
    val desc = clip.description
    val sensitive = desc.extras?.getBoolean(ClipDescription.EXTRA_IS_SENSITIVE) == true
    val item = clip.getItemAt(0)
    val text = item.text?.toString()
    val uri = item.uri
    val mime = uri?.let { runCatching { resolver.getType(it) }.getOrNull() }
      ?: (0 until desc.mimeTypeCount).firstNotNullOfOrNull { desc.getMimeType(it) }
    val kind = ClipKind.of(sensitive, text, if (text == null && uri != null) mime else null) ?: return false
    val fingerprint = (text ?: uri.toString()).hashCode()
    return add(kind, if (kind.hidden) null else text ?: uri?.toString(), mime, source, via, grabMs, fingerprint)
  }

  /**
   * Saves text the owner chose to hand over from the selection menu, after they tapped Save or Pin. Same kind rules as [capture]:
   * a one-time code is stored without its text. Strongroom is never saved. True when a clip was added or pinned.
   */
  @Synchronized
  fun saveShared(prepared: SharedText.Prepared, source: String?, pin: Boolean): Boolean {
    // Limit: [source] is the activity's callingPackage, which is null when the host did not use startActivityForResult, so this refusal only works
    // when Android names the caller. Strongroom's own fields are covered because its text menu runs from an Activity.
    if (source == STRONGROOM || !mayCapture(source)) return false
    val added = add(prepared.kind, prepared.text, "text/plain", source, "menu", null, prepared.fingerprint)
    if (!pin) return added
    val db = writableDatabase
    val id = (if (prepared.text == null)
      db.rawQuery("SELECT id FROM clips WHERE kind = ? AND text IS NULL ORDER BY at DESC, id DESC LIMIT 1", arrayOf(prepared.kind.id))
    else
      db.rawQuery("SELECT id FROM clips WHERE kind = ? AND text = ? ORDER BY at DESC, id DESC LIMIT 1", arrayOf(prepared.kind.id, prepared.text))
      ).use { c -> if (c.moveToFirst()) c.getLong(0) else null } ?: return added
    setPinned(id, true)
    return true
  }

  // Hidden clips dedupe on an in-memory fingerprint only: a hash stored on disk would leak them.
  @Synchronized
  private fun add(kind: ClipKind, text: String?, mime: String?, source: String?, via: String, grabMs: Long?, fingerprint: Int): Boolean {
    val dismissed = if (prefs.contains(DISMISSED)) prefs.getInt(DISMISSED, 0) else null
    if (CaptureGate.skip(via, fingerprint, lastFingerprint, dismissed)) return false
    lastFingerprint = fingerprint
    val db = writableDatabase
    prune(db)
    if (!kind.hidden) {
      db.rawQuery("SELECT kind, text FROM clips ORDER BY at DESC, id DESC LIMIT 1", null).use { c ->
        if (c.moveToFirst() && c.getString(0) == kind.id && c.getString(1) == text) return false
      }
    }
    db.insert("clips", null, ContentValues().apply {
      put("at", System.currentTimeMillis())
      put("kind", kind.id)
      put("text", text)
      put("mime", mime)
      put("source", source)
      put("via", via)
      put("grab_ms", grabMs)
    })
    prefs.edit().remove(DISMISSED).apply()
    return true
  }

  // Deleting the newest clip remembers it, so the same clipboard isn't saved again on the next open.
  @Synchronized
  fun remove(id: Long) {
    val db = writableDatabase
    val newest = newest(db)
    db.delete("clips", "id = ?", arrayOf(id.toString()))
    if (newest?.first != id) return
    forget(newest.second)
  }

  /** Deletes every clip. The newest is remembered like a single delete, so it isn't saved again on the next open. */
  @Synchronized
  fun clearAll() {
    val db = writableDatabase
    val newest = newest(db)
    db.delete("clips", null, null)
    forget(newest?.second)
  }

  private fun newest(db: SQLiteDatabase): Pair<Long, String?>? =
    db.rawQuery("SELECT id, text FROM clips ORDER BY at DESC, id DESC LIMIT 1", null).use { c ->
      if (c.moveToFirst()) c.getLong(0) to c.getString(1) else null
    }

  private fun forget(text: String?) {
    lastFingerprint = null
    text?.let { prefs.edit().putInt(DISMISSED, it.hashCode()).apply() }
  }

  /** Pinned clips first, then newest first. Expired clips are deleted before reading. */
  @Synchronized
  fun recent(limit: Int): List<Clip> {
    val db = writableDatabase
    prune(db)
    return db.rawQuery(
      "SELECT id, at, kind, text, mime, source, via, grab_ms, pinned FROM clips ORDER BY pinned DESC, at DESC, id DESC LIMIT ?",
      arrayOf(limit.toString()),
    ).use { c ->
      buildList {
        while (c.moveToNext()) {
          add(Clip(c.getLong(0), c.getLong(1), c.getString(2), c.getString(3), c.getString(4), c.getString(5),
            c.getString(6), if (c.isNull(7)) null else c.getLong(7), c.getInt(8) != 0))
        }
      }
    }
  }

  /**
   * Text clips whose folded text holds every word of [query], pinned first then newest, one page. Matching is in Kotlin ([ClipSearch]),
   * so Arabic and Urdu spellings meet; the table and its columns are unchanged. Expired clips are deleted before reading.
   */
  @Synchronized
  fun search(query: String, limit: Int, offset: Int): List<Clip> {
    val words = ClipSearch.terms(query)
    if (words.isEmpty()) return emptyList()
    val db = writableDatabase
    prune(db)
    var skip = offset.coerceAtLeast(0)
    val max = ClipSearch.clampLimit(limit)
    return db.rawQuery(
      "SELECT id, at, kind, text, mime, source, via, grab_ms, pinned FROM clips WHERE kind = 'text' AND text IS NOT NULL ORDER BY pinned DESC, at DESC, id DESC",
      null,
    ).use { c ->
      buildList {
        while (size < max && c.moveToNext()) {
          if (!ClipSearch.matches(c.getString(3), words)) continue
          if (skip > 0) { skip--; continue }
          add(Clip(c.getLong(0), c.getLong(1), c.getString(2), c.getString(3), c.getString(4), c.getString(5),
            c.getString(6), if (c.isNull(7)) null else c.getLong(7), c.getInt(8) != 0))
        }
      }
    }
  }

  @Synchronized
  fun setPinned(id: Long, pinned: Boolean) {
    val values = ContentValues().apply { Expiry.pinColumns(pinned, System.currentTimeMillis()).forEach { (k, v) -> put(k, v) } }
    writableDatabase.update("clips", values, "id = ?", arrayOf(id.toString()))
  }

  // Read-only: no prune here, so a share query never writes (the app deletes expired rows, a read does not).
  @Synchronized
  fun pinnedRows(sinceId: Long): List<Array<Any?>> =
    readableDatabase.rawQuery(
      "SELECT id, kind, text, pinned, COALESCE(pinned_at, at), source FROM clips " +
        "WHERE pinned = 1 AND kind = 'text' AND text IS NOT NULL AND id > ? ORDER BY id ASC LIMIT ?",
      arrayOf(sinceId.toString(), ClipLinks.PINNED_MAX_ROWS.toString()),
    ).use { c ->
      buildList {
        while (c.moveToNext()) {
          ClipLinks.pinnedRow(c.getLong(0), c.getString(1), c.getString(2), c.getInt(3) != 0, c.getLong(4), c.getString(5))?.let(::add)
        }
      }
    }

  fun nexusReadsPinned(): Boolean = prefs.getBoolean(NEXUS_PINNED, false)

  fun setNexusReadsPinned(on: Boolean) {
    prefs.edit().putBoolean(NEXUS_PINNED, on).commit()
  }

  /** End time of the owner's pause (0 = not paused, Long.MAX_VALUE = until turned back on). */
  fun pausedUntil(): Long = prefs.getLong(PAUSED_UNTIL, CapturePolicy.NOT_PAUSED)

  /** Pauses for "10m", "1h" or "until-resumed"; an unknown choice changes nothing. Returns the end time now stored. */
  fun pause(choice: String): Long {
    val until = CapturePolicy.pauseUntil(choice, System.currentTimeMillis()) ?: return pausedUntil()
    prefs.edit().putLong(PAUSED_UNTIL, until).commit()
    return until
  }

  fun resume() {
    prefs.edit().remove(PAUSED_UNTIL).commit()
  }

  fun neverSaveApps(): Set<String> = CapturePolicy.decode(prefs.getString(NEVER_APPS, null))

  @Synchronized
  fun setNeverSave(pkg: String, on: Boolean) {
    prefs.edit().putString(NEVER_APPS, CapturePolicy.encode(CapturePolicy.with(neverSaveApps(), pkg, on))).commit()
  }

  /** The one decision every save path asks: the pause and the never-save list. */
  fun mayCapture(source: String?): Boolean =
    CapturePolicy.allows(pausedUntil(), System.currentTimeMillis(), source, neverSaveApps())

  @Volatile private var lastCopyRefused = false

  /** The service calls this for every copy it sees, so the app-open read cannot save a copy the policy refused. */
  fun noteCopy(source: String?) {
    lastCopyRefused = CapturePolicy.refusedAfterCopy(mayCapture(source))
  }

  fun noteRefused() {
    lastCopyRefused = true
  }

  fun mayCaptureOnOpen(): Boolean =
    CapturePolicy.appOpenAllows(lastCopyRefused, pausedUntil(), System.currentTimeMillis(), neverSaveApps())

  /** Null when saving is allowed, else the plain reason (used by the menu entry). */
  fun refusal(source: String?): String? =
    CapturePolicy.refusal(pausedUntil(), System.currentTimeMillis(), source, neverSaveApps())

  fun heartbeat() {
    prefs.edit().putLong(LAST_SEEN, System.currentTimeMillis()).apply()
  }

  fun lastSeenAt(): Long? = prefs.getLong(LAST_SEEN, 0L).takeIf { it > 0L }

  fun retentionDays(): Int = Expiry.days(if (prefs.contains(RETENTION)) prefs.getInt(RETENTION, 0) else null)

  @Synchronized
  fun setRetentionDays(days: Int) {
    prefs.edit().putInt(RETENTION, Expiry.days(days)).apply()
    prune(writableDatabase)
  }

  private fun prune(db: SQLiteDatabase) {
    val now = System.currentTimeMillis()
    val days = retentionDays()
    val expired = db.rawQuery("SELECT id, kind, at, pinned, pinned_at FROM clips", null).use { c ->
      buildList { while (c.moveToNext()) if (Expiry.expired(c.getString(1), Expiry.savedAt(c.getString(1), c.getLong(2), if (c.isNull(4)) null else c.getLong(4)), c.getInt(3) != 0, now, days)) add(c.getLong(0)) }
    }
    if (expired.isEmpty()) return
    db.beginTransaction()
    try {
      expired.forEach { db.delete("clips", "id = ?", arrayOf(it.toString())) }
      db.setTransactionSuccessful()
    } finally {
      db.endTransaction()
    }
  }

  /** The clip's text, moved to the top, or null when it has none to put back (hidden, image, file). */
  @Synchronized
  fun reuse(id: Long): String? {
    val db = writableDatabase
    val text = db.rawQuery("SELECT text FROM clips WHERE id = ? AND kind = 'text'", arrayOf(id.toString())).use { c ->
      if (c.moveToFirst()) c.getString(0) else null
    } ?: return null
    db.update("clips", ContentValues().apply { put("at", System.currentTimeMillis()) }, "id = ?", arrayOf(id.toString()))
    lastFingerprint = text.hashCode()
    return text
  }

  companion object {
    @Volatile private var instance: ClipStore? = null
    @Volatile var onAdded: (() -> Unit)? = null

    fun get(context: Context): ClipStore =
      instance ?: synchronized(this) { instance ?: ClipStore(context.applicationContext).also { instance = it } }
  }
}
