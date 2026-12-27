package expo.modules.designmedia.core

import kotlin.math.max
import kotlin.math.min

// What the reel picker measured on each photo, kept in files/reel-signals.txt so a photo is read once: one line per
// photo, "id modified camera sharpness paper colour edges rhythm flat [faces [area]]", ? for faces not looked for yet. A line for a photo whose modified time
// changed is measured again. The file is the app's own, but it is still read as untrusted: a bad line is skipped.
data class ReelMeasure(
  val camera: Boolean, val sharpness: Double, val pixels: PixelSignals,
  val faces: List<FaceBox>? = null, // null until faces were looked for
  val area: FaceBox? = null, // the picture without the black bars baked in around it; null when there are none
)

// A face as shares of the photo's displayed width and height (top-left origin).
data class FaceBox(val x: Double, val y: Double, val w: Double, val h: Double)

object ReelCache {
  const val MAX_LINES = 20_000
  const val MAX_FACES = 12

  fun encode(rows: Map<Long, Pair<Long, ReelMeasure>>): String = buildString {
    for ((id, v) in rows.entries.sortedBy { it.key }.takeLast(MAX_LINES)) {
      val (modified, m) = v
      val p = m.pixels
      append(id).append(' ').append(modified).append(' ').append(if (m.camera) 1 else 0).append(' ').append(f(m.sharpness))
      for (x in listOf(p.paper, p.colour, p.edges, p.rhythm, p.flat)) append(' ').append(f(x))
      if (m.faces != null || m.area != null) append(' ').append(m.faces?.let { fs -> if (fs.isEmpty()) "-" else fs.joinToString(";", transform = ::box) } ?: "?")
      m.area?.let { append(' ').append(box(it)) }
      append('\n')
    }
  }

  private fun box(b: FaceBox) = listOf(b.x, b.y, b.w, b.h).joinToString(",") { f(it) }

  private fun f(v: Double) = "%.4f".format(java.util.Locale.ROOT, v)

  fun decode(text: String?): Map<Long, Pair<Long, ReelMeasure>> {
    if (text == null) return emptyMap()
    val out = HashMap<Long, Pair<Long, ReelMeasure>>()
    for (line in text.lineSequence().take(MAX_LINES)) {
      val parts = line.trim().split(' ')
      if (parts.size !in 9..11) continue
      val id = parts[0].toLongOrNull() ?: continue
      val modified = parts[1].toLongOrNull() ?: continue
      val nums = parts.subList(3, 9).map { it.toDoubleOrNull()?.takeIf { v -> v.isFinite() } }
      if (nums.any { it == null } || parts[2] !in setOf("0", "1")) continue
      val n = nums.map { it!! }
      val faces = if (parts.size > 9 && parts[9] != "?") parseFaces(parts[9]) ?: continue else null
      val area = if (parts.size == 11) parseFaces(parts[10])?.singleOrNull() ?: continue else null
      out[id] = modified to ReelMeasure(parts[2] == "1", n[0], PixelSignals(n[1], n[2], n[3], n[4], n[5]), faces, area)
    }
    return out
  }

  private fun parseFaces(s: String): List<FaceBox>? {
    if (s == "-") return emptyList()
    val boxes = s.split(';').map { b -> b.split(',').mapNotNull { it.toDoubleOrNull() } }
    if (boxes.size > MAX_FACES || boxes.any { it.size != 4 }) return null
    return boxes.map { FaceBox(it[0], it[1], it[2], it[3]) }.filter(::sane)
  }

  private fun sane(b: FaceBox) = b.w > 0 && b.h > 0 && b.x >= 0 && b.y >= 0 && b.x + b.w <= 1.0001 && b.y + b.h <= 1.0001

  // android.media.FaceDetector reports a face's mid-point between the eyes and the eye distance, in pixels of the
  // bitmap it looked at. A face box is about 2 eye distances wide and 2.4 tall, a little lower than the eyes.
  fun faceBox(midX: Double, midY: Double, eyes: Double, bitmapW: Int, bitmapH: Int): FaceBox? {
    if (bitmapW <= 0 || bitmapH <= 0 || eyes <= 0) return null
    val w = 2.0 * eyes
    val h = 2.4 * eyes
    val x0 = max(0.0, midX - w / 2); val y0 = max(0.0, midY - h * 0.4)
    val x1 = min(bitmapW.toDouble(), midX + w / 2); val y1 = min(bitmapH.toDouble(), midY + h * 0.6)
    if (x1 <= x0 || y1 <= y0) return null
    return FaceBox(x0 / bitmapW, y0 / bitmapH, (x1 - x0) / bitmapW, (y1 - y0) / bitmapH)
  }

  // Lines another call wrote while this one worked (theirs) win, except where this call measured something new: a line it
  // changed from what it first read (snapshot). Faces either side found are kept when the other side has none.
  fun merge(
    snapshot: Map<Long, Pair<Long, ReelMeasure>>, ours: Map<Long, Pair<Long, ReelMeasure>>, theirs: Map<Long, Pair<Long, ReelMeasure>>,
  ): Map<Long, Pair<Long, ReelMeasure>> {
    val out = HashMap(theirs)
    for ((id, v) in ours) {
      if (snapshot[id] == v && id in theirs) continue
      val t = theirs[id]
      out[id] = if (t != null && t.first == v.first && v.second.faces == null && t.second.faces != null) v.first to v.second.copy(faces = t.second.faces) else v
    }
    return out
  }

  // A camera original: EXIF Make or Model is there (screenshots, downloads and app graphics have neither).
  fun cameraOriginal(make: String?, model: String?): Boolean = !make.isNullOrBlank() || !model.isNullOrBlank()
}
