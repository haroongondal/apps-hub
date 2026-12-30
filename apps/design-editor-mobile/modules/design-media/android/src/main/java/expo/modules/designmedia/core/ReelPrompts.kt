package expo.modules.designmedia.core

import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.security.MessageDigest
import kotlin.math.exp
import kotlin.math.sqrt

// CLIP zero-shot kinds for the reel picker (reel-redesign.md, section 4.2): each photo's stored vector against a fixed
// table of prompts. The prompts' text vectors are made once on the phone with the search's own text model and kept in
// files/reel-prompts.bin, under a key of the model revision and a hash of this table. Nothing leaves the phone.
object ReelPrompts {
  const val VERSION = 1
  const val LOGIT_SCALE = 100.0

  // kind to prompts. No prompt here may describe a thing that shows a face, such as an ID card: portraits then score as documents.
  val TABLE: List<Pair<String, List<String>>> = listOf(
    "document" to listOf("a photo of a receipt", "a photo of a bill or invoice", "a scanned document", "a page of printed text", "a photo of a form", "a handwritten note", "a whiteboard"),
    "screen" to listOf("a screenshot of a phone screen", "a photo of a computer screen", "a photo of a TV screen"),
    "graphic" to listOf("a meme with text", "a sticker", "a chart or graph", "a QR code", "an advertisement poster"),
    "people" to listOf("a photo of people smiling", "a group photo of family and friends", "a selfie", "children playing"),
    "place" to listOf("a landscape", "a city street", "a beach", "mountains", "a sunset"),
    "event" to listOf("a wedding", "a birthday party", "a festive dinner", "Eid celebration", "a concert"),
  )
  val PROMPTS: List<String> = TABLE.flatMap { it.second }
  // Not a reel kind: these tell a photo of an old print from a blurry photo (Clean up). They never change the reel's scores.
  val PRINTS = listOf("an old printed photograph", "a photo of a framed picture", "a page of a photo album", "a faded old family photograph")
  val ALL: List<String> = PROMPTS + PRINTS
  // shortcut: blurry photos of people are rarely found, because this cut leans to "print" (a photo close to no prompt gets 4 of 24, just below);
  // set it from the real cosines of family prints and of blurry portraits, read from the phone's own model.
  const val PRINT_CUT = 0.25
  // An old family print shows people at a wedding or a dinner, so those prompts say nothing against a print and are not asked.
  fun isPrint(photo: FloatArray, vectors: List<FloatArray>): Boolean {
    require(vectors.size == ALL.size) { "prompts" }
    val asked = vectors.filterIndexed { i, _ -> KIND_OF.getOrNull(i) !in setOf("people", "event") }
    return shares(photo, asked).takeLast(PRINTS.size).sum() >= PRINT_CUT
  }

  val KIND_OF: List<String> = TABLE.flatMap { (k, ps) -> ps.map { k } }
  val KINDS = listOf("document", "screen", "graphic", "people", "place", "event")

  fun tableHash(): String {
    val md = MessageDigest.getInstance("SHA-256")
    md.update("v$VERSION".toByteArray())
    for ((k, ps) in TABLE) { md.update(0); md.update(k.toByteArray()); for (p in ps) { md.update(1); md.update(p.toByteArray()) } }
    for (p in PRINTS) { md.update(2); md.update(p.toByteArray()) }
    return md.digest().take(8).joinToString("") { "%02x".format(it) }
  }

  fun cacheKey(modelRevision: String) = "$modelRevision:${tableHash()}"

  private fun unit(v: FloatArray): FloatArray {
    var s = 0.0
    for (x in v) s += x * x
    val n = sqrt(s).takeIf { it > 0 } ?: return v
    return FloatArray(v.size) { (v[it] / n).toFloat() }
  }

  // The photo's int8 vector (PhotoIndex) as a unit float vector.
  fun photoUnit(vec: ByteArray): FloatArray = unit(FloatArray(vec.size) { vec[it].toFloat() })

  fun cosine(a: FloatArray, b: FloatArray): Double {
    var s = 0.0
    for (i in a.indices) s += a[i] * b[i]
    return s
  }

  // Softmax at CLIP's logit scale: each prompt's share of the photo.
  private fun shares(photo: FloatArray, prompts: List<FloatArray>): List<Double> {
    val logits = prompts.map { LOGIT_SCALE * cosine(photo, it) }
    val top = logits.max()
    val e = logits.map { exp(it - top) }
    val sum = e.sum()
    return e.map { it / sum }
  }

  // The shares over the reel's prompts (the first of the vectors), summed per kind (the six sum to 1).
  fun kindScores(photo: FloatArray, prompts: List<FloatArray>): Map<String, Double> {
    require(prompts.size >= PROMPTS.size) { "prompts" }
    val out = KINDS.associateWith { 0.0 }.toMutableMap()
    shares(photo, prompts.take(PROMPTS.size)).forEachIndexed { i, v -> out[KIND_OF[i]] = out.getValue(KIND_OF[i]) + v }
    return out
  }

  // Each photo's cosine to the query words, divided by the best one (0 for a photo that does not match at all).
  fun relevance(photos: List<FloatArray>, query: FloatArray): List<Double> {
    val q = unit(query)
    val raw = photos.map { maxOf(0.0, cosine(it, q)) }
    val best = raw.maxOrNull()?.takeIf { it > 0 } ?: return raw.map { 0.0 }
    return raw.map { it / best }
  }

  // The cache file: magic, key, count and dimension, then the unit vectors as little-endian floats.
  private val MAGIC = byteArrayOf('R'.code.toByte(), 'P'.code.toByte(), 'V'.code.toByte(), '1'.code.toByte())

  fun encodeCache(key: String, vectors: List<FloatArray>): ByteArray {
    val k = key.toByteArray()
    val dim = vectors.firstOrNull()?.size ?: 0
    val b = ByteBuffer.allocate(4 + 4 + k.size + 8 + vectors.size * dim * 4).order(ByteOrder.LITTLE_ENDIAN)
    b.put(MAGIC).putInt(k.size).put(k).putInt(vectors.size).putInt(dim)
    for (v in vectors) { require(v.size == dim) { "dimension" }; for (x in v) b.putFloat(x) }
    return b.array()
  }

  // null for a file of another key, version or shape (it is then made again), never an exception.
  fun decodeCache(bytes: ByteArray, key: String): List<FloatArray>? = runCatching {
    val b = ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN)
    val magic = ByteArray(4).also { b.get(it) }
    if (!magic.contentEquals(MAGIC)) return null
    val kn = b.int
    if (kn !in 0..1024) return null
    val k = ByteArray(kn).also { b.get(it) }
    if (String(k) != key) return null
    val count = b.int
    val dim = b.int
    if (count != ALL.size || dim !in 1..4096 || b.remaining() != count * dim * 4) return null
    List(count) { FloatArray(dim) { b.float } }
  }.getOrNull()

  fun unitAll(vectors: List<FloatArray>) = vectors.map(::unit)
}
