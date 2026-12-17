package expo.modules.designmedia.android

import android.content.Context
import android.net.Uri
import android.provider.DocumentsContract
import android.provider.OpenableColumns
import android.util.Log
import expo.modules.designmedia.core.AtomicFile
import expo.modules.designmedia.core.BeatCache
import expo.modules.designmedia.core.BeatGrid
import expo.modules.designmedia.core.Beats
import expo.modules.designmedia.core.MonoDown
import java.io.File

// The reel's song, decoded on the phone (the first 180 s, mono at 11,025 Hz) and its beats found by core/Beats.kt. The
// result is cached in files/reel-beats.txt by a hash of the song's address, size and modified time. Nothing is sent
// anywhere and the song file is only read.
object SongBeats {
  private const val TAG = "SongBeats"
  private val lock = Any()

  private fun file(ctx: Context) = File(ctx.filesDir, "reel-beats.txt")

  // The grid as the TS adapter reads it (BeatGrid in reel-plan.ts), or null when the file has no sound or is too short.
  fun find(ctx: Context, address: String): Map<String, Any>? {
    val uri = Uri.parse(address)
    val (size, modified) = stamp(ctx, uri)
    val key = BeatCache.key(address, size, modified)
    val cached = synchronized(lock) { BeatCache.decode(AtomicFile(file(ctx)).read()) }
    if (cached.containsKey(key)) return cached[key]?.let(::wire)
    var down: MonoDown? = null
    Waveform.pcm(ctx, uri) { pcm, channels, rate ->
      val d = down ?: MonoDown(rate, channels).also { down = it }
      d.add(pcm)
      !d.full
    }
    val grid = down?.result()?.let(Beats::analyze)
    runCatching {
      synchronized(lock) {
        val rows = BeatCache.decode(AtomicFile(file(ctx)).read())
        AtomicFile(file(ctx)).write(BeatCache.encode(BeatCache.put(rows, key, grid)))
      }
    }.onFailure { Log.w(TAG, "beat cache not written: ${it.javaClass.simpleName}") }
    return grid?.let(::wire)
  }

  private fun wire(g: BeatGrid): Map<String, Any> = mapOf(
    "bpm" to g.bpm, "beats" to g.beats.toList(), "downbeat" to g.downbeat, "confidence" to g.confidence, "bestStartS" to g.bestStartS,
  )

  // Size and modified time, so a changed file is analysed again; 0 where the provider does not say.
  private fun stamp(ctx: Context, uri: Uri): Pair<Long, Long> {
    if (uri.scheme == "file") return File(uri.path ?: "").let { it.length() to it.lastModified() }
    return runCatching {
      ctx.contentResolver.query(uri, null, null, null, null)?.use { c ->
        if (!c.moveToFirst()) return@use 0L to 0L
        val s = c.getColumnIndex(OpenableColumns.SIZE).takeIf { it >= 0 }?.let { if (c.isNull(it)) 0L else c.getLong(it) } ?: 0L
        val m = c.getColumnIndex(DocumentsContract.Document.COLUMN_LAST_MODIFIED).takeIf { it >= 0 }?.let { if (c.isNull(it)) 0L else c.getLong(it) } ?: 0L
        s to m
      } ?: (0L to 0L)
    }.getOrDefault(0L to 0L)
  }
}
