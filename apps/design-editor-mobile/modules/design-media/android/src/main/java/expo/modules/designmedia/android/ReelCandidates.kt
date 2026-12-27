package expo.modules.designmedia.android

import android.content.ContentUris
import android.content.Context
import android.graphics.Bitmap
import android.graphics.ImageDecoder
import android.media.ExifInterface
import android.media.FaceDetector
import android.net.Uri
import android.provider.MediaStore
import android.util.Base64
import android.util.Log
import android.util.Size
import expo.modules.designmedia.core.AtomicFile
import expo.modules.designmedia.core.ClipModels
import expo.modules.designmedia.core.FaceBox
import expo.modules.designmedia.core.PhotoTimes
import expo.modules.designmedia.core.ReelCache
import expo.modules.designmedia.core.ReelMeasure
import expo.modules.designmedia.core.ReelPrompts
import expo.modules.designmedia.core.ReelSignals
import java.io.File
import kotlin.math.max
import kotlin.math.roundToInt

// The photos a reel may pick from, with what the picker scores (ReelCandidate in packages/media-core/src/reel-score.ts):
// size, folder, camera original, sharpness, pixel signals, CLIP kinds, relevance to the words, Clean up's verdict and the
// stored vector. Everything is read and measured on the phone and stays in the app's own folder; the location in EXIF is
// never read.
object ReelCandidates {
  private const val TAG = "ReelCandidates"
  const val MAX = 500
  const val THUMB = 256
  const val FACE_SIDE = 512
  const val MAX_FACES = 8
  private val IMAGES = MediaStore.Images.Media.EXTERNAL_CONTENT_URI
  private val lock = Any()

  // Version 3: black bars are looked for too, so photos measured before are measured again and the old files removed.
  private fun cacheFile(ctx: Context) = File(ctx.filesDir, "reel-signals-3.txt").also {
    for (old in listOf("reel-signals.txt", "reel-signals-2.txt")) File(ctx.filesDir, old).delete()
  }
  private fun promptFile(ctx: Context) = File(ctx.filesDir, "reel-prompts.bin")

  private class Meta(val id: Long, val takenAt: Long, val modified: Long, val w: Int, val h: Int, val mime: String, val folder: String)

  fun list(ctx: Context, fromMs: Long, toMs: Long, uris: List<String>?, query: String?): List<Map<String, Any?>> {
    val metas = gallery(ctx, fromMs, toMs, uris)
    if (metas.isEmpty()) return emptyList()
    val rows = runCatching { PhotoSearch.rows(ctx) }.getOrDefault(emptyMap())
    val prompts = runCatching { prompts(ctx) }.onFailure { Log.w(TAG, "prompts: ${it.javaClass.simpleName}") }.getOrNull()
    val queryVec = query?.let { q -> runCatching { PhotoSearch.queryVector(ctx, q) }.getOrNull() }
    val verdicts = runCatching { CleanupTool.reelQuality(ctx, metas.map { uriOf(it.id) }) }.getOrDefault(emptyList()).associateBy { it["uri"] as String }
    val (sw, sh) = screen(ctx)
    val measured = measure(ctx, metas)
    val units = metas.map { m -> rows[m.id]?.let { ReelPrompts.photoUnit(it.vec) } }
    val relevance = if (queryVec == null) null else ReelPrompts.relevance(units.map { it ?: FloatArray(queryVec.size) }, queryVec)
    return metas.mapIndexed { i, m ->
      val uri = uriOf(m.id)
      val row = rows[m.id]
      val got = measured[m.id]
      mapOf(
        "uri" to uri, "takenAt" to m.takenAt, "width" to m.w, "height" to m.h, "mime" to m.mime, "folder" to m.folder,
        "camera" to (got?.camera ?: false), "screenSized" to ReelSignals.screenSized(m.w, m.h, sw, sh),
        "sharpness" to (row?.scores?.laplacian?.toDouble() ?: got?.sharpness),
        "pixels" to got?.pixels?.let { p -> mapOf("paper" to p.paper, "colour" to p.colour, "edges" to p.edges, "rhythm" to p.rhythm, "flat" to p.flat) },
        "kinds" to (if (prompts != null && units[i] != null) ReelPrompts.kindScores(units[i]!!, prompts) else null),
        "relevance" to relevance?.get(i)?.takeIf { units[i] != null },
        "verdict" to verdicts[uri]?.let { v -> mapOf("blurry" to v["blurry"], "dark" to v["dark"], "group" to v["group"], "best" to v["best"]) },
        "vec" to row?.vec?.let { Base64.encodeToString(it, Base64.NO_WRAP) },
        "faces" to got?.faces?.let(::boxes),
        "area" to got?.area?.let { boxes(listOf(it)).first() },
      )
    }
  }

  // Faces for the photos the picker is about to use (FaceDetector on a 512 px copy), cached with the other measures.
  fun faces(ctx: Context, uris: List<String>): List<Map<String, Any?>> {
    val ids = uris.mapNotNull { idOf(it) }.distinct().take(200)
    val metas = gallery(ctx, Long.MIN_VALUE, Long.MAX_VALUE, ids.map(::uriOf))
    val snapshot = synchronized(lock) { ReelCache.decode(AtomicFile(cacheFile(ctx)).read()) }
    val cache = snapshot.toMutableMap()
    var changed = false
    val out = metas.map { m ->
      val hit = cache[m.id]?.takeIf { it.first == m.modified }?.second
      val faces = hit?.faces ?: detect(ctx, uriOf(m.id)).also { fs ->
        if (hit != null) { cache[m.id] = m.modified to hit.copy(faces = fs); changed = true }
      }
      mapOf("uri" to uriOf(m.id), "faces" to boxes(faces))
    }
    if (changed) synchronized(lock) { AtomicFile(cacheFile(ctx)).write(ReelCache.encode(mergeLatest(ctx, snapshot, cache))) }
    return out
  }

  // Each face as [x, y, width, height]; the TS adapter turns them into boxes.
  private fun boxes(fs: List<FaceBox>) = fs.map { listOf(it.x, it.y, it.w, it.h) }

  // Another call may have written lines meanwhile: theirs win unless this call measured something newer (ReelCache.merge).
  private fun mergeLatest(ctx: Context, snapshot: Map<Long, Pair<Long, ReelMeasure>>, ours: Map<Long, Pair<Long, ReelMeasure>>) =
    ReelCache.merge(snapshot, ours, ReelCache.decode(AtomicFile(cacheFile(ctx)).read()))

  private fun measure(ctx: Context, metas: List<Meta>): Map<Long, ReelMeasure> {
    val snapshot = synchronized(lock) { ReelCache.decode(AtomicFile(cacheFile(ctx)).read()) }
    val cache = snapshot.toMutableMap()
    val out = HashMap<Long, ReelMeasure>()
    var changed = false
    for (m in metas) {
      val hit = cache[m.id]?.takeIf { it.first == m.modified }?.second
      if (hit != null) { out[m.id] = hit; continue }
      val fresh = runCatching { measureOne(ctx, m) }.onFailure { Log.w(TAG, "measure: ${it.javaClass.simpleName}") }.getOrNull() ?: continue
      out[m.id] = fresh
      cache[m.id] = m.modified to fresh
      changed = true
    }
    if (changed) synchronized(lock) { AtomicFile(cacheFile(ctx)).write(ReelCache.encode(mergeLatest(ctx, snapshot, cache))) }
    return out
  }

  private fun measureOne(ctx: Context, m: Meta): ReelMeasure {
    val uri = uriOf(m.id)
    val camera = runCatching {
      ctx.contentResolver.openInputStream(Uri.parse(uri))?.use { s -> ExifInterface(s).let { ReelCache.cameraOriginal(it.getAttribute(ExifInterface.TAG_MAKE), it.getAttribute(ExifInterface.TAG_MODEL)) } } ?: false
    }.getOrDefault(false)
    val thumb = ctx.contentResolver.loadThumbnail(Uri.parse(uri), Size(THUMB, THUMB), null)
    val bmp = if (thumb.config == Bitmap.Config.ARGB_8888) thumb else thumb.copy(Bitmap.Config.ARGB_8888, false)
    val px = IntArray(bmp.width * bmp.height)
    bmp.getPixels(px, 0, bmp.width, 0, 0, bmp.width, bmp.height)
    val signals = ReelSignals.of(px, bmp.width, bmp.height)
    val area = ReelSignals.picture(px, bmp.width, bmp.height)
    if (bmp !== thumb) bmp.recycle()
    thumb.recycle()
    // Sharpness on the same 512 px copy and the same Laplacian as the photo index (Gallery.scores), so a photo the index
    // has not reached yet is not ranked sharper for being measured smaller.
    val sharp = Gallery.scores(ctx, m.id)?.laplacian?.toDouble() ?: 0.0
    return ReelMeasure(camera, sharp, signals, area = area)
  }

  private fun detect(ctx: Context, uri: String): List<FaceBox> = runCatching {
    val src = ImageDecoder.decodeBitmap(ImageDecoder.createSource(ctx.contentResolver, Uri.parse(uri))) { d, info, _ ->
      val s = FACE_SIDE.toDouble() / max(info.size.width, info.size.height)
      // FaceDetector needs an even width.
      d.setTargetSize(((info.size.width * s).roundToInt() / 2 * 2).coerceAtLeast(2), (info.size.height * s).roundToInt().coerceAtLeast(1))
      d.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
    }
    val bmp = src.copy(Bitmap.Config.RGB_565, false)
    src.recycle()
    val found = arrayOfNulls<FaceDetector.Face>(MAX_FACES)
    val n = FaceDetector(bmp.width, bmp.height, MAX_FACES).findFaces(bmp, found)
    val point = android.graphics.PointF()
    val boxes = (0 until n).mapNotNull { k ->
      val f = found[k] ?: return@mapNotNull null
      if (f.confidence() < 0.3f) return@mapNotNull null
      f.getMidPoint(point)
      ReelCache.faceBox(point.x.toDouble(), point.y.toDouble(), f.eyesDistance().toDouble(), bmp.width, bmp.height)
    }
    bmp.recycle()
    boxes
  }.onFailure { Log.w(TAG, "faces: ${it.javaClass.simpleName}") }.getOrDefault(emptyList())

  // The prompt table's text vectors, made once with the search's text model and cached by model and table.
  @Synchronized fun prompts(ctx: Context): List<FloatArray>? {
    if (!PhotoSearch.ready(ctx)) return null
    val key = ReelPrompts.cacheKey(ClipModels.REVISION)
    val f = promptFile(ctx)
    if (f.isFile) ReelPrompts.decodeCache(f.readBytes(), key)?.let { return it }
    val vecs = PhotoSearch.textVectors(ctx, ReelPrompts.ALL)?.let(ReelPrompts::unitAll) ?: return null
    runCatching {
      val tmp = File(f.parentFile, f.name + ".tmp")
      tmp.writeBytes(ReelPrompts.encodeCache(key, vecs))
      if (!tmp.renameTo(f)) tmp.delete()
    }
    return vecs
  }

  private fun gallery(ctx: Context, fromMs: Long, toMs: Long, uris: List<String>?): List<Meta> {
    val only = uris?.mapNotNull { idOf(it) }?.toSet()
    val cols = arrayOf(
      MediaStore.Images.Media._ID, MediaStore.Images.Media.DATE_TAKEN, MediaStore.Images.Media.DATE_MODIFIED, MediaStore.Images.Media.WIDTH,
      MediaStore.Images.Media.HEIGHT, MediaStore.Images.Media.ORIENTATION, MediaStore.Images.Media.MIME_TYPE, MediaStore.Images.Media.RELATIVE_PATH,
    )
    val all = HashMap<Long, Meta>()
    val times = ArrayList<Pair<Long, Long>>()
    val cursor = ctx.contentResolver.query(IMAGES, cols, null, null, null) ?: throw GalleryUnreadable()
    cursor.use { c ->
      while (c.moveToNext()) {
        val id = c.getLong(0)
        if (only != null && id !in only) continue
        val taken = PhotoTimes.takenAt(if (c.isNull(1)) null else c.getLong(1), c.getLong(2))
        val turned = c.getInt(5) % 180 != 0
        val w = c.getInt(3); val h = c.getInt(4)
        all[id] = Meta(id, taken, c.getLong(2), if (turned) h else w, if (turned) w else h, c.getString(6) ?: "", c.getString(7) ?: "")
        times += id to taken
      }
    }
    // At most MAX, spread evenly across the window (or across the search's matches), oldest first: never just the newest.
    return PhotoTimes.forReel(times, fromMs, toMs, only).mapNotNull { all[it] }
  }

  private fun screen(ctx: Context): Pair<Int, Int> {
    val wm = ctx.getSystemService(android.view.WindowManager::class.java) ?: return 0 to 0
    val b = wm.maximumWindowMetrics.bounds
    return b.width() to b.height()
  }

  private fun uriOf(id: Long) = ContentUris.withAppendedId(IMAGES, id).toString()
  private fun idOf(uri: String): Long? =
    if (uri.startsWith("$IMAGES/")) runCatching { ContentUris.parseId(Uri.parse(uri)) }.getOrNull() else null
}
