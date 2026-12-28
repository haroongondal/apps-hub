package expo.modules.clipboardcore.android

import android.content.ClipData
import android.content.ClipDescription
import android.content.ClipboardManager
import android.content.ContentResolver
import android.content.ContentValues
import android.content.Context
import android.database.Cursor
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.os.PersistableBundle
import androidx.core.content.FileProvider
import expo.modules.clipboardcore.core.BubblePlace
import expo.modules.clipboardcore.core.CaptureGate
import expo.modules.clipboardcore.core.CapturePolicy
import expo.modules.clipboardcore.core.ClipLinks
import expo.modules.clipboardcore.core.ClipSchema
import expo.modules.clipboardcore.core.ClipKind
import expo.modules.clipboardcore.core.ClipSearch
import expo.modules.clipboardcore.core.Expiry
import expo.modules.clipboardcore.core.ImageClip
import expo.modules.clipboardcore.core.ListedSpells
import expo.modules.clipboardcore.core.SavedText
import expo.modules.clipboardcore.core.SharedText
import java.io.File
import java.io.InputStream
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicReference

private const val STRONGROOM = "com.haroon.strongroom"
private const val RETENTION = "retention_days"
private const val NEXUS_PINNED = "nexus_reads_pinned"
private const val LAST_SEEN = "last_seen_at"
private const val PAUSED_UNTIL = "paused_until"
private const val NEVER_APPS = "never_save_apps"
/** These two are version 13's: a deleted clip's hash and the last refusal, both replaced by [SETTLED_AT]. */
private const val DISMISSED = "dismissed_fingerprint"
private const val LAST_COPY_REFUSED_AT = "last_copy_refused_at"
private const val SETTLED_AT = "settled_at"
private const val LISTED_SPELLS = "listed_spells"
/** Longest stored text prune reads back to look for a code an older build saved as text. */
private const val RECHECK_CHARS = 256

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
  /** An image clip's thumbnail as a file:// address inside this app, or null. */
  val thumb: String? = null,
  /** The name of a saved text; null for a clip. */
  val label: String? = null,
) {
  fun toMap() = mapOf(
    "id" to id, "at" to at, "kind" to kind, "text" to text, "mime" to mime,
    "source" to source, "via" to via, "grabMs" to grabMs, "pinned" to pinned, "thumb" to thumb, "label" to label,
  )
}

class ClipStore private constructor(context: Context) : SQLiteOpenHelper(context, "clips.db", null, ClipSchema.VERSION) {
  private val app: Context = context
  @Volatile private var lastFingerprint: Int? = null
  /** The last image claimed in [lastFingerprint] whose bytes did not come in, or not yet: it is no repeat, so it is not settled. */
  @Volatile private var unreadImage: Int? = null
  /** When the whole store was last swept in this process; null until the first save or read. */
  @Volatile private var lastFullPrune: Long? = null
  private val imageBusy = AtomicBoolean(false)
  private val mainHandler = Handler(Looper.getMainLooper())
  private val prefs = context.getSharedPreferences("clip_store", Context.MODE_PRIVATE)

  override fun onCreate(db: SQLiteDatabase) {
    db.execSQL(ClipSchema.CREATE)
  }

  override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) {
    ClipSchema.upgrade(oldVersion, ImageClip.filed(imageDir().list()?.toList() ?: emptyList())).forEach { db.execSQL(it) }
  }

  /**
   * Every read of the clipboard. [maySave] decides by the copy time before the content is read. Null when the clipboard is empty or cannot be
   * read yet (our window has no focus).
   */
  fun read(clipboard: ClipboardManager, source: String?, via: String, grabMs: Long?): Boolean? {
    val stamp = runCatching { clipboard.primaryClipDescription?.timestamp }.getOrNull() ?: return null
    if (!maySave(source, stamp)) return false
    return capture(runCatching { clipboard.primaryClip }.getOrNull() ?: return null, stamp, source, via, grabMs)
  }

  /** The read when the app or the bubble opens: the copy's app is unknown. */
  fun captureOnOpen(clipboard: ClipboardManager): Boolean? = read(clipboard, null, "app", null)

  /** Puts a saved clip back on the clipboard. The store knows this copy, so no read saves it again, also after the clip is deleted. */
  fun put(clipboard: ClipboardManager, clip: ClipData) {
    clipboard.setPrimaryClip(clip)
    settle(System.currentTimeMillis())
  }

  private fun capture(clip: ClipData, stamp: Long, source: String?, via: String, grabMs: Long?): Boolean {
    if (clip.itemCount == 0) return false
    val resolver = app.contentResolver
    val desc = clip.description
    val sensitive = desc.extras?.getBoolean(ClipDescription.EXTRA_IS_SENSITIVE) == true
    val item = clip.getItemAt(0)
    val text = item.text?.toString()
    val uri = item.uri
    val mime = uri?.let { runCatching { resolver.getType(it) }.getOrNull() }
      ?: (0 until desc.mimeTypeCount).firstNotNullOfOrNull { desc.getMimeType(it) }
    val kind = ClipKind.of(sensitive, text, if (text == null && uri != null) mime else null) ?: return false
    if (kind == ClipKind.IMAGE && uri != null) return captureImage(resolver, uri, stamp, source, via, grabMs)
    val fingerprint = (text ?: uri.toString()).hashCode()
    val id = addId(kind, if (kind.hidden) null else text ?: uri?.toString(), mime, source, via, grabMs, fingerprint, afterInsert = null)
    if (id >= 0L) settle(stamp)
    return id > 0L
  }

  /**
   * Saves an image clip with its bytes, off the calling thread: another app's provider can be slow or never answer, so the read runs on its own
   * thread with a 5 s limit and the row appears when it is done (then [onAdded] fires). [maySave] already ran in [read] and runs
   * again before the row is made. Nothing is saved, and no row is made, for a scheme other than content, our own providers, bytes without a real
   * PNG, JPEG or WebP magic, over 25 MB, a read that fails or times out, or an image that cannot be decoded into a thumbnail. Returns false: the row is not there yet.
   */
  private fun captureImage(resolver: ContentResolver, uri: Uri, stamp: Long, source: String?, via: String, grabMs: Long?): Boolean {
    if (!ImageClip.uriAllowed(uri.scheme, uri.authority)) return false
    val fingerprint = uri.toString().hashCode()
    if (CaptureGate.skip(fingerprint, lastFingerprint)) {
      if (fingerprint != unreadImage) settle(stamp)
      return false
    }
    if (!imageBusy.compareAndSet(false, true)) return false
    // Remembered now so the same image is not read again on every app open, whether this read works or not.
    lastFingerprint = fingerprint
    unreadImage = fingerprint
    val released = AtomicBoolean(false)
    val timedOut = AtomicBoolean(false)
    val stream = AtomicReference<InputStream?>(null)
    fun release() { if (released.compareAndSet(false, true)) imageBusy.set(false) }
    val watchdog = watchdogs.schedule({
      timedOut.set(true)
      runCatching { stream.get()?.close() }
      release()
    }, ImageClip.TIMEOUT_MS, TimeUnit.MILLISECONDS)
    val tmp = File(tmpDir().also { it.mkdirs() }, "t-${System.nanoTime()}")
    Thread {
      try {
        val mime = readToTemp(resolver, uri, tmp, { stream.set(it) }, timedOut)
        if (mime == null || timedOut.get() || !maySave(source, stamp)) {
          tmp.delete()
        } else {
          unreadImage = null
          val id = if (isNewestImage(tmp)) 0L
            else addId(ClipKind.IMAGE, uri.toString(), mime, source, via, grabMs, fingerprint, claimed = true) { id -> promoteImage(id, tmp) }
          if (id > 0L) mainHandler.post { onAdded?.invoke() } else tmp.delete()
          if (id >= 0L) settle(stamp)
        }
      } catch (_: Throwable) {
        tmp.delete()
      } finally {
        watchdog.cancel(false)
        release()
      }
    }.apply { isDaemon = true; name = "clip-image-read" }.start()
    return false
  }

  /** True when [tmp] holds the same picture as the newest clip: an app such as Chrome gives each copy a new address, so [CaptureGate] can't tell. */
  private fun isNewestImage(tmp: File): Boolean {
    val id = readableDatabase.rawQuery(ClipSchema.NEWEST, null).use { c ->
      if (c.moveToFirst() && c.getString(1) == ClipKind.IMAGE.id) c.getLong(0) else null
    } ?: return false
    val newest = File(imageDir(), ImageClip.fileName(id))
    if (newest.length() != tmp.length()) return false
    return runCatching { newest.inputStream().buffered().use { a -> tmp.inputStream().buffered().use { b -> ImageClip.sameBytes(a, b) } } }.getOrDefault(false)
  }

  /** Streams [uri] into [tmp]; the mime type when it is a real image within the limit, else null. Checks the first 16 bytes before reading on. */
  private fun readToTemp(resolver: ContentResolver, uri: Uri, tmp: File, opened: (InputStream) -> Unit, timedOut: AtomicBoolean): String? = try {
    resolver.openInputStream(uri)?.use { input ->
      opened(input)
      if (timedOut.get()) return@use null
      val head = ByteArray(ImageClip.HEAD_BYTES)
      var n = 0
      while (n < head.size) {
        val r = input.read(head, n, head.size - n)
        if (r < 0) break
        n += r
      }
      val magic = head.copyOf(n)
      if (ImageClip.sniff(magic) == null) return@use null
      var total = n.toLong()
      var refused = false
      tmp.outputStream().use { out ->
        out.write(magic)
        val buf = ByteArray(64 * 1024)
        while (true) {
          val r = input.read(buf)
          if (r < 0) break
          total += r
          if (!ImageClip.sizeAllowed(total) || timedOut.get()) { refused = true; break }
          out.write(buf, 0, r)
        }
      }
      if (refused) return@use null
      ImageClip.accept(total, magic)
    }
  } catch (_: Throwable) {
    null
  }

  private fun imageDir() = File(app.filesDir, ImageClip.DIR)
  private fun thumbDir() = File(app.filesDir, ImageClip.THUMB_DIR)
  private fun tmpDir() = File(app.filesDir, ImageClip.TMP_DIR)

  /** Makes the thumbnail from the temp file and moves it to files/clips/<id>; false (and nothing left behind) when either fails. */
  private fun promoteImage(id: Long, tmp: File): Boolean {
    val ok = runCatching {
      val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
      BitmapFactory.decodeFile(tmp.path, bounds)
      if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return@runCatching false
      val (w, h) = ImageClip.thumbSize(bounds.outWidth, bounds.outHeight)
      var sample = 1
      while (bounds.outWidth / (sample * 2) >= w && bounds.outHeight / (sample * 2) >= h) sample *= 2
      val small = BitmapFactory.decodeFile(tmp.path, BitmapFactory.Options().apply { inSampleSize = sample }) ?: return@runCatching false
      val thumb = Bitmap.createScaledBitmap(small, w, h, true)
      imageDir().mkdirs(); thumbDir().mkdirs()
      File(thumbDir(), ImageClip.thumbName(id)).outputStream().use { thumb.compress(Bitmap.CompressFormat.PNG, 100, it) }
      tmp.renameTo(File(imageDir(), ImageClip.fileName(id)))
    }.getOrDefault(false)
    if (!ok) deleteImageFiles(listOf(id))
    return ok
  }

  private fun deleteImageFiles(ids: Collection<Long>) {
    ids.forEach { id ->
      File(imageDir(), ImageClip.fileName(id)).delete()
      File(thumbDir(), ImageClip.thumbName(id)).delete()
    }
  }

  private fun thumbOf(id: Long): String? = File(thumbDir(), ImageClip.thumbName(id)).takeIf { it.isFile }?.let { Uri.fromFile(it).toString() }

  private fun clipRow(c: Cursor): Clip {
    val clip = Clip(c.getLong(0), c.getLong(1), c.getString(2), c.getString(3), c.getString(4), c.getString(5),
      c.getString(6), if (c.isNull(7)) null else c.getLong(7), c.getInt(8) != 0, label = c.getString(9))
    return if (clip.kind == ClipKind.IMAGE.id) clip.copy(thumb = thumbOf(clip.id)) else clip
  }

  /**
   * Saves text the owner chose to hand over from the selection menu, after they tapped Save or Pin. Same kind rules as [capture]:
   * a one-time code is stored without its text. Strongroom is never saved. The same text as the newest clip is not saved twice, and says so.
   */
  @Synchronized
  fun saveShared(prepared: SharedText.Prepared, source: String?, pin: Boolean): SharedText.Outcome {
    // Limit: [source] is the activity's callingPackage, which is null when the host did not use startActivityForResult, so this refusal only works
    // when Android names the caller. Strongroom's own fields are covered because its text menu runs from an Activity.
    if (source == STRONGROOM || !mayCapture(source)) return SharedText.Outcome.NOTHING
    val added = add(prepared.kind, prepared.text, "text/plain", source, "menu", null, prepared.fingerprint)
    val id = storedId(prepared)
    if (pin && id != null) setPinned(id, true)
    return SharedText.outcome(added, pinned = pin && id != null, stored = id != null)
  }

  /** The newest row holding [prepared]; a code has no stored text, so only one this process saved last counts as the same code. */
  private fun storedId(prepared: SharedText.Prepared): Long? {
    val db = writableDatabase
    return (if (prepared.text == null) {
      if (lastFingerprint != prepared.fingerprint) return null
      db.rawQuery("SELECT id FROM clips WHERE kind = ? AND text IS NULL AND ${ClipSchema.HISTORY} ORDER BY at DESC, id DESC LIMIT 1", arrayOf(prepared.kind.id))
    } else {
      db.rawQuery("SELECT id FROM clips WHERE kind = ? AND text = ? AND ${ClipSchema.HISTORY} ORDER BY at DESC, id DESC LIMIT 1", arrayOf(prepared.kind.id, prepared.text))
    }).use { c -> if (c.moveToFirst()) c.getLong(0) else null }
  }

  // Hidden clips dedupe on an in-memory fingerprint only: a hash stored on disk would leak them.
  @Synchronized
  private fun add(kind: ClipKind, text: String?, mime: String?, source: String?, via: String, grabMs: Long?, fingerprint: Int): Boolean =
    addId(kind, text, mime, source, via, grabMs, fingerprint, afterInsert = null) > 0L

  /**
   * Inserts the row and returns its id, 0 when nothing was to be added (a repeat), or -1 when the row could not be written: that copy is not
   * settled and may be read again. [afterInsert] stores the image bytes; when it fails the row is removed again.
   * [claimed]: [captureImage] already set [lastFingerprint] to this fingerprint before its read, so that is not a repeat.
   */
  @Synchronized
  private fun addId(
    kind: ClipKind, text: String?, mime: String?, source: String?, via: String, grabMs: Long?, fingerprint: Int,
    claimed: Boolean = false, afterInsert: ((Long) -> Boolean)?,
  ): Long {
    if (CaptureGate.skip(fingerprint, lastFingerprint, claimed)) return 0L
    lastFingerprint = fingerprint
    val db = writableDatabase
    prune(db)
    if (!kind.hidden) {
      db.rawQuery(ClipSchema.NEWEST, null).use { c ->
        if (c.moveToFirst() && c.getString(1) == kind.id && c.getString(2) == text) return 0L
      }
    }
    // addId and the sweep are both @Synchronized on the store, so the sweep never sees a row whose file is still coming.
    val row = ContentValues().apply {
      put("at", System.currentTimeMillis())
      put("kind", kind.id)
      put("text", text)
      put("mime", mime)
      put("source", source)
      put("via", via)
      put("grab_ms", grabMs)
      if (afterInsert != null) put("has_file", 1)
    }
    // Not insert(): when it fails (a full disk) it writes the clip to the system log.
    val id = runCatching { db.insertOrThrow("clips", null, row) }.getOrDefault(-1L)
    if (id <= 0L) {
      lastFingerprint = null
      return -1L
    }
    if (afterInsert != null && !afterInsert(id)) {
      db.delete("clips", "id = ?", arrayOf(id.toString()))
      return 0L
    }
    return id
  }

  /**
   * Deletes a clip for good. The clipboard may still hold it, but that copy was settled when it was saved, so it cannot return. Nothing is settled
   * here: a copy that was not read yet must still be saved. Copying the same thing again later saves it again.
   */
  @Synchronized
  fun remove(id: Long) {
    lastFingerprint = null
    writableDatabase.delete("clips", "id = ?", arrayOf(id.toString()))
    deleteImageFiles(listOf(id))
  }

  /** Deletes every clip, like [remove]. Saved texts stay; each goes only by its own [remove]. */
  @Synchronized
  fun clearAll() {
    lastFingerprint = null
    writableDatabase.delete("clips", ClipSchema.HISTORY, null)
    imageDir().deleteRecursively()
    tmpDir().deleteRecursively()
    thumbDir().deleteRecursively()
  }

  /** The bubble's list: the first [limit] saved texts and text clips, in the order of [ClipSchema.ORDER]. Reads only as many rows as it needs. */
  @Synchronized
  fun recentText(limit: Int): List<Clip> {
    val db = writableDatabase
    prune(db)
    return db.rawQuery("${ClipSchema.ROWS} ${ClipSchema.ORDER}", null).use { c ->
      BubblePlace.panelRows(generateSequence { if (c.moveToNext()) clipRow(c) else null }, { it.kind }, limit)
    }
  }

  /** Saved texts first, then pinned clips, then newest first. Expired clips are deleted before reading. */
  @Synchronized
  fun recent(limit: Int): List<Clip> {
    val db = writableDatabase
    prune(db)
    return db.rawQuery("${ClipSchema.ROWS} ${ClipSchema.ORDER} LIMIT ?", arrayOf(limit.toString())).use { c ->
      buildList {
        while (c.moveToNext()) {
          add(clipRow(c))
        }
      }
    }
  }

  /**
   * Saved texts (by name or text) and text clips whose folded text holds every word of [query], in the order of [recent], one page. Matching is in Kotlin ([ClipSearch]),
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
      "${ClipSchema.ROWS} WHERE kind = 'text' AND text IS NOT NULL ${ClipSchema.ORDER}",
      null,
    ).use { c ->
      buildList {
        while (size < max && c.moveToNext()) {
          if (!ClipSearch.matches(ClipSearch.searched(c.getString(9), c.getString(3)), words)) continue
          if (skip > 0) { skip--; continue }
          add(clipRow(c))
        }
      }
    }
  }

  @Synchronized
  fun setPinned(id: Long, pinned: Boolean) {
    val values = ContentValues().apply { Expiry.pinColumns(pinned, System.currentTimeMillis()).forEach { (k, v) -> put(k, v) } }
    // A saved text stays pinned until it is deleted.
    writableDatabase.update("clips", values, "id = ? AND ${ClipSchema.HISTORY}", arrayOf(id.toString()))
  }

  /**
   * Keeps [text] under [name] until the owner deletes it. [id] is the clip to name, which leaves the history, or the saved text to change; null
   * for a new one, and one that went while its name was typed is saved as new. The owner typed or chose this text here, so neither the pause nor
   * the never-save list is asked, and neither changes.
   */
  @Synchronized
  fun saveText(id: Long?, name: String, text: String): SavedText {
    val ready = SavedText.check(name, text)
    if (ready != SavedText.SAVED) return ready
    val now = System.currentTimeMillis()
    val db = writableDatabase
    val changed = db.compileStatement(ClipSchema.SAVE).use { s ->
      s.bindString(1, name.trim())
      s.bindString(2, text)
      s.bindLong(3, now)
      s.bindLong(4, id ?: 0L)
      s.executeUpdateDelete()
    }
    if (changed > 0) {
      // As after a delete: the next copy of this text is a new clip.
      lastFingerprint = null
      return SavedText.SAVED
    }
    // Throws when it cannot, as the update above does; the module answers "failed". insert() would write the text to the system log.
    val added = db.insertOrThrow("clips", null, ContentValues().apply {
      put("at", now)
      put("kind", ClipKind.TEXT.id)
      put("text", text)
      put("via", "typed")
      put("pinned", 1)
      put("pinned_at", now)
      put("label", name.trim())
    })
    return if (added > 0L) SavedText.SAVED else SavedText.FAILED
  }

  // Read-only: no prune here, so a share query never writes (the app deletes expired rows, a read does not).
  @Synchronized
  fun pinnedRows(sinceId: Long): List<Array<Any?>> = ClipLinks.pinnedPage(sinceId, savedTexts()) { since, limit ->
    readableDatabase.rawQuery(ClipSchema.PINNED, arrayOf(since.toString(), limit.toString())).use { c ->
      buildList {
        while (c.moveToNext()) {
          add(ClipLinks.StoredPin(c.getLong(0), c.getString(1), c.getString(2), c.getInt(3) != 0, c.getLong(4), c.getString(5), c.getString(6)))
        }
      }
    }
  }

  private fun savedTexts(): List<String> =
    readableDatabase.rawQuery("SELECT text FROM clips WHERE label IS NOT NULL AND text IS NOT NULL", null).use { c ->
      buildList { while (c.moveToNext()) add(c.getString(0)) }
    }

  fun nexusReadsPinned(): Boolean = prefs.getBoolean(NEXUS_PINNED, false)

  fun setNexusReadsPinned(on: Boolean) {
    prefs.edit().putBoolean(NEXUS_PINNED, on).commit()
  }

  /** End time of the owner's pause (0 = not paused, Long.MAX_VALUE = until turned back on); a timed pause that ran out leaves its past end. */
  fun pausedUntil(): Long = prefs.getLong(PAUSED_UNTIL, CapturePolicy.NOT_PAUSED)

  /** Pauses for "10m", "1h" or "until-resumed"; an unknown choice changes nothing. Returns the end time now stored. */
  fun pause(choice: String): Long {
    val until = CapturePolicy.pauseUntil(choice, System.currentTimeMillis()) ?: return pausedUntil()
    prefs.edit().putLong(PAUSED_UNTIL, until).commit()
    return until
  }

  // The end goes to the settled mark and the pause itself goes, so a clock set back after this does not pause saving again.
  fun resume() {
    settle(System.currentTimeMillis())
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

  // All that is kept about copies that must not be saved (again): the time up to which they are settled. A copy is settled once it was saved or
  // found a repeat, when Clipboard put it there itself, when it was refused, and when the owner resumed saving. In prefs with commit(), not
  // memory or apply(): HyperOS can kill the process right after, and a fresh one must still know. Never cleared, only moved on: a newer copy
  // has a later time.
  @Synchronized
  private fun settledAt(): Long {
    val stored = prefs.getLong(SETTLED_AT, 0L)
    val mark = CapturePolicy.settled(stored, System.currentTimeMillis())
    if (mark != stored) prefs.edit().putLong(SETTLED_AT, mark).commit()
    return mark
  }

  @Synchronized
  private fun settle(until: Long) {
    if (until > settledAt()) prefs.edit().putLong(SETTLED_AT, until).commit()
  }

  /** The service calls this for every event that looks like a copy. One that is allowed changes nothing: it may be a click that copied nothing. */
  fun noteCopy(source: String?) {
    if (!mayCapture(source)) noteRefused()
  }

  fun noteRefused() = settle(System.currentTimeMillis() + CapturePolicy.REFUSED_GRACE_MS)

  init {
    // A process that died with a listed app in front left its spell open. It ends now, not then: a copy made in between may be that app's.
    endSpell()
    if (prefs.contains(LAST_COPY_REFUSED_AT) || prefs.contains(DISMISSED)) {
      settle(System.currentTimeMillis())
      prefs.edit().remove(LAST_COPY_REFUSED_AT).remove(DISMISSED).commit()
    }
  }

  /** The service calls this on every window change: [event] is the app that sent it, [active] the app whose own window is in front, null when unknown. */
  fun noteWindow(event: String?, active: String?) {
    // Brings the mark back after the clock went back, before the next copy is judged by it.
    settledAt()
    val never = neverSaveApps()
    ListedSpells.listedInFront(event, active, app.packageName) { CapturePolicy.listed(it, never) }?.let(::noteListed)
  }

  /** The service stopped watching, so it cannot tell when the listed app leaves the front. */
  fun endSpell() = noteListed(false)

  @Synchronized
  private fun noteListed(listed: Boolean) {
    val before = ListedSpells.decode(prefs.getString(LISTED_SPELLS, null))
    val after = ListedSpells.note(before, listed, System.currentTimeMillis())
    if (after != before) prefs.edit().putString(LISTED_SPELLS, ListedSpells.encode(after)).commit()
  }

  private fun copiedInListedApp(stamp: Long): Boolean =
    ListedSpells.covers(ListedSpells.decode(prefs.getString(LISTED_SPELLS, null)), stamp)

  /** The one rule for a clip on the clipboard, asked before its content is read. [stamp] is its ClipDescription.timestamp. */
  private fun maySave(source: String?, stamp: Long): Boolean = mayCapture(source) && !copiedInListedApp(stamp) &&
    CapturePolicy.appOpenAllows(settledAt(), stamp, pausedUntil(), System.currentTimeMillis(), neverSaveApps())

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
    pruneAll(writableDatabase)
  }

  // The index the code delete below uses. Here, not in onCreate or onUpgrade, so the table's version is unchanged; onOpen runs after both.
  override fun onOpen(db: SQLiteDatabase) {
    super.onOpen(db)
    if (!db.isReadOnly) runCatching { db.execSQL("CREATE INDEX IF NOT EXISTS clips_kind_at ON clips (kind, at)") }
  }

  /**
   * Runs before every save and read. The whole-store sweep reads every row, so it runs at most once an hour (and at the first use in a
   * process, and after the clock went back); in between, only expired one-time codes are deleted, through the (kind, at) index, so a code
   * still goes at exactly 10 minutes.
   */
  @Synchronized
  private fun prune(db: SQLiteDatabase) {
    val now = System.currentTimeMillis()
    if (Expiry.fullPruneDue(lastFullPrune, now)) return pruneAll(db)
    val (atOrBefore, after) = Expiry.codeGoneBounds(now)
    db.delete("clips", "kind = ? AND (at <= ? OR at > ?)", arrayOf(ClipKind.CODE.id, atOrBefore.toString(), after.toString()))
  }

  @Synchronized
  private fun pruneAll(db: SQLiteDatabase) {
    val now = System.currentTimeMillis()
    lastFullPrune = now
    val days = retentionDays()
    val all = mutableListOf<Long>()
    val clamps = mutableMapOf<Long, Map<String, Long>>()
    val toHide = mutableListOf<Long>()
    val images = mutableListOf<ImageClip.Row>()
    // Short text rows are read back too: an older build saved some codes as text, and they follow the code rule (10 minutes, no text).
    val expired = db.rawQuery(
      ClipSchema.sweepSelect(RECHECK_CHARS), null,
    ).use { c ->
      buildList {
        while (c.moveToNext()) {
          val id = c.getLong(0)
          all.add(id)
          if (c.getString(1) == ClipKind.IMAGE.id) images.add(ImageClip.Row(id, c.getInt(3) != 0, c.getInt(6) != 0))
          val pinnedAt = if (c.isNull(4)) null else c.getLong(4)
          when (val fate = Expiry.sweep(c.getString(1), c.getString(5), c.getLong(2), c.getInt(3) != 0, pinnedAt, now, days)) {
            Expiry.Sweep.Delete -> add(id)
            is Expiry.Sweep.Keep -> {
              if (fate.hide) toHide.add(id)
              if (fate.clamps.isNotEmpty()) clamps[id] = fate.clamps
            }
          }
        }
      }
    }
    // Clips dated in the future after the clock went back: their times come back to now, so they age from here.
    clamps.forEach { (id, cols) ->
      db.update("clips", ContentValues().apply { cols.forEach { (k, v) -> put(k, v) } }, "id = ?", arrayOf(id.toString()))
    }
    toHide.forEach { id ->
      db.update("clips", ContentValues().apply { put("kind", ClipKind.CODE.id); putNull("text") }, "id = ?", arrayOf(id.toString()))
    }
    // A process that died between saving an image clip and moving its file in left a row that shows nothing: it goes too, unless the
    // owner pinned it or it is a legacy row that never had a file.
    val gone = expired + ImageClip.broken(images.filter { it.id !in expired }, imageDir().list()?.toList() ?: emptyList())
    if (gone.isNotEmpty()) {
      db.beginTransaction()
      try {
        gone.forEach { db.delete("clips", "id = ?", arrayOf(it.toString())) }
        db.setTransactionSuccessful()
      } finally {
        db.endTransaction()
      }
      deleteImageFiles(gone)
    }
    sweepImages((all - gone.toSet()).toSet())
  }

  /** Deletes image files whose clip is gone (a failed delete or a crash can leave them). */
  private fun sweepImages(live: Set<Long>) {
    val now = System.currentTimeMillis()
    tmpDir().listFiles()?.forEach { if (ImageClip.staleTemp(it.lastModified(), now)) it.delete() }
    for (dir in listOf(imageDir(), thumbDir())) {
      val names = dir.list()?.toList() ?: continue
      ImageClip.orphans(names, live).forEach { File(dir, it).delete() }
    }
  }

  /**
   * The clip's text for [put], moved to the top, or null when it has none to put back (hidden, image, file). A saved text keeps its place, and is
   * marked sensitive so the phone's copy preview and other keyboards' histories do not show or keep it.
   */
  @Synchronized
  fun reuse(id: Long): ClipData? {
    val db = writableDatabase
    val (text, saved) = db.rawQuery("SELECT text, label IS NOT NULL FROM clips WHERE id = ? AND kind = 'text' AND text IS NOT NULL", arrayOf(id.toString())).use { c ->
      if (c.moveToFirst()) c.getString(0) to (c.getInt(1) != 0) else null
    } ?: return null
    val clip = ClipData.newPlainText("Clipboard", text)
    if (saved) {
      clip.description.extras = PersistableBundle().apply { putBoolean(ClipDescription.EXTRA_IS_SENSITIVE, true) }
      return clip
    }
    db.update("clips", ContentValues().apply { put("at", System.currentTimeMillis()) }, "id = ?", arrayOf(id.toString()))
    lastFingerprint = text.hashCode()
    return clip
  }

  /**
   * An image clip's address on our own FileProvider, moved to the top, or null when the clip is not an image or its bytes are gone. The clipboard
   * gives the app that pastes it a temporary read grant. The fingerprint is set so the copy we just made is not saved again.
   */
  @Synchronized
  fun reuseImage(id: Long): Uri? {
    val db = writableDatabase
    val isImage = db.rawQuery("SELECT 1 FROM clips WHERE id = ? AND kind = 'image'", arrayOf(id.toString())).use { it.moveToFirst() }
    if (!isImage) return null
    val file = File(imageDir(), ImageClip.fileName(id)).takeIf { it.isFile } ?: return null
    val uri = runCatching { FileProvider.getUriForFile(app, ImageClip.AUTHORITY, file) }.getOrNull() ?: return null
    db.update("clips", ContentValues().apply { put("at", System.currentTimeMillis()) }, "id = ?", arrayOf(id.toString()))
    lastFingerprint = uri.toString().hashCode()
    return uri
  }

  companion object {
    @Volatile private var instance: ClipStore? = null
    @Volatile var onAdded: (() -> Unit)? = null
    private val watchdogs = Executors.newSingleThreadScheduledExecutor { r -> Thread(r, "clip-image-watchdog").apply { isDaemon = true } }

    fun get(context: Context): ClipStore =
      instance ?: synchronized(this) { instance ?: ClipStore(context.applicationContext).also { instance = it } }
  }
}
