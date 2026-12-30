package expo.modules.designmedia.core

import java.io.File
import java.io.FileOutputStream
import java.nio.ByteBuffer
import java.nio.file.Files
import java.nio.file.StandardCopyOption
import kotlin.math.roundToInt
import kotlin.math.sqrt

const val SEARCH_LIMIT = 60
// Measured on 1,000 COCO photos (2026-11-17): a fixed 0.25 hid real matches for one-word queries, and phone
// galleries score lower than COCO, so words keep everything within SEARCH_MARGIN of the best match.
const val SEARCH_FLOOR = 0.20f
const val SEARCH_MARGIN = 0.05f
// Photo-to-photo scores run much higher than word-to-photo ones, so More like this keeps a plain floor.
const val SIMILAR_FLOOR = 0.25f
private const val TEMPLATE_MAX_WORDS = 3

// CLIP was trained on captions; a short query worded as one ranks better (24 of 25 top hits right, against 20).
fun searchText(query: String): String {
  val q = query.trim()
  return if (q.split(Regex("\\s+")).size <= TEMPLATE_MAX_WORDS) "a photo of $q" else q
}

private const val DIM = 512
private const val HEADER = 16
private const val RECORD = 24 + DIM + 28
private const val THERMAL_SEVERE = 3
private val MAGIC = "CLIPIDX\u0000".toByteArray(Charsets.ISO_8859_1)

data class PhotoKey(val id: Long, val modified: Long, val size: Long)

class PhotoRow(val key: PhotoKey, val vec: ByteArray, val scores: PhotoScores)

fun quantize(v: FloatArray): ByteArray {
  val norm = sqrt(v.sumOf { (it * it).toDouble() }).toFloat()
  val scale = if (norm == 0f) 0f else 127f / norm
  return ByteArray(v.size) { (v[it] * scale).roundToInt().coerceIn(-127, 127).toByte() }
}

object PhotoIndexFile {
  // v2 added the Clean up scores to each record; a v1 file reads as empty, so the job scans again. v3 added the edge fineness
  // at the end: a v2 file keeps its rows, with NaN for the fineness (never blurry) until remeasure has been over them.
  const val VERSION = 3

  private fun header(): ByteArray = ByteBuffer.allocate(HEADER).put(MAGIC).putInt(VERSION).putInt(DIM).array()

  private fun encode(rows: List<PhotoRow>): ByteArray {
    val buf = ByteBuffer.allocate(rows.size * RECORD)
    rows.forEach {
      val s = it.scores
      buf.putLong(it.key.id).putLong(it.key.modified).putLong(it.key.size).put(it.vec)
        .putLong(s.dhash).putFloat(s.mean).putFloat(s.spread).putFloat(s.laplacian).putShort(s.width.toShort()).putShort(s.height.toShort()).putFloat(s.fineness)
    }
    return buf.array()
  }

  // A wrong magic, version or width means "scan again", never an error.
  fun read(f: File): List<PhotoRow> {
    if (!f.exists()) return emptyList()
    val buf = ByteBuffer.wrap(f.readBytes())
    if (buf.remaining() < HEADER) return emptyList()
    val magic = ByteArray(MAGIC.size).also { buf.get(it) }
    val version = buf.getInt()
    if (!magic.contentEquals(MAGIC) || version !in 2..VERSION || buf.getInt() != DIM) return emptyList()
    val record = if (version == 2) RECORD - 4 else RECORD
    val rows = ArrayList<PhotoRow>(buf.remaining() / record)
    while (buf.remaining() >= record) {
      val key = PhotoKey(buf.getLong(), buf.getLong(), buf.getLong())
      val vec = ByteArray(DIM).also { buf.get(it) }
      rows.add(PhotoRow(key, vec, PhotoScores(buf.getLong(), buf.getFloat(), buf.getFloat(), buf.getFloat(), buf.getShort().toInt(), buf.getShort().toInt(), if (version == 2) Float.NaN else buf.getFloat())))
    }
    return rows
  }

  fun append(f: File, rows: List<PhotoRow>) {
    val fresh = !f.exists() || f.length() == 0L
    FileOutputStream(f, true).use { out ->
      if (fresh) out.write(header())
      out.write(encode(rows))
    }
  }

  fun rewrite(f: File, rows: List<PhotoRow>) {
    val tmp = File(f.parentFile, f.name + ".tmp")
    FileOutputStream(tmp).use { it.write(header() + encode(rows)) }
    Files.move(tmp.toPath(), f.toPath(), StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING)
  }
}

fun unmeasured(rows: List<PhotoRow>): Int = rows.count { it.scores.fineness.isNaN() }

const val REMEASURE_SAVE = 250

// Measures the rows a v2 file left without a fineness, in place. A photo that cannot be read (null) stays as it was.
// Saves as it goes and not only at the end: Android may kill the app in the middle, and then nothing else runs.
fun remeasure(rows: MutableList<PhotoRow>, save: () -> Unit, scores: (Long) -> PhotoScores?) {
  var done = 0
  try {
    for ((i, r) in rows.withIndex()) if (r.scores.fineness.isNaN()) {
      scores(r.key.id)?.let { rows[i] = PhotoRow(r.key, r.vec, it) }
      if (++done % REMEASURE_SAVE == 0) save()
    }
  } finally {
    save()
  }
}

data class IndexDiff(val toEmbed: List<PhotoKey>, val keep: List<PhotoRow>)

fun diff(gallery: List<PhotoKey>, index: List<PhotoRow>): IndexDiff {
  val indexed = index.associateBy { it.key }
  val present = gallery.toSet()
  return IndexDiff(
    toEmbed = gallery.filter { it !in indexed },
    keep = index.filter { it.key in present }.distinctBy { it.key },
  )
}

// Keeps scores >= max(floor, best - margin); the default margin keeps everything above the floor.
fun rank(rows: List<PhotoRow>, query: FloatArray, limit: Int, floor: Float, margin: Float = Float.POSITIVE_INFINITY): List<Long> {
  val norm = sqrt(query.sumOf { (it * it).toDouble() }).toFloat()
  if (norm == 0f) return emptyList()
  val q = FloatArray(query.size) { query[it] / (norm * 127f) }
  val scored = rows.map { row ->
    var s = 0f
    for (i in q.indices) s += row.vec[i] * q[i]
    row.key.id to s
  }.sortedByDescending { it.second }
  val cut = maxOf(floor, (scored.firstOrNull()?.second ?: 0f) - margin)
  return scored.takeWhile { it.second >= cut }.take(limit).map { it.first }
}

// Heat is checked first: plugging in doesn't fix it.
fun pauseReason(batteryPct: Int, charging: Boolean, thermalStatus: Int): String? = when {
  thermalStatus >= THERMAL_SEVERE -> "heat"
  batteryPct < 20 && !charging -> "battery"
  else -> null
}

fun shouldPause(batteryPct: Int, charging: Boolean, thermalStatus: Int): Boolean = pauseReason(batteryPct, charging, thermalStatus) != null

// The index format is part of the stamp, so a stamp saved by an older build never matches and the next check asks for a scan.
fun indexStamp(gallery: String): String = "v${PhotoIndexFile.VERSION}:$gallery"

fun needsScan(saved: String?, current: String): Boolean = saved != current
