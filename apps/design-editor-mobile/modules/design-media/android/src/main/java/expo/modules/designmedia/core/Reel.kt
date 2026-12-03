package expo.modules.designmedia.core

import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.roundToLong

// A reel's moves, transitions, title, ending and look: the `reel` block media-core's planReel puts on a compose plan
// (packages/media-core/src/reel-plan.ts). This is the phone's side of the same maths, kept equal to it by
// fixtures/reel-golden.json. The block is checked here like any plan field (reelProblem mirrors the TypeScript check).

// A crop of the photo, as shares of its displayed width and height (0..1, top-left origin).
data class ReelRect(val x: Double, val y: Double, val w: Double, val h: Double) {
  fun lerp(to: ReelRect, u: Double) = ReelRect(x + (to.x - x) * u, y + (to.y - y) * u, w + (to.w - w) * u, h + (to.h - h) * u)

  // Shows the middle 1/scale of this crop: the picture grows by scale about the frame's centre.
  fun zoomed(scale: Double): ReelRect {
    if (scale == 1.0) return this
    val nw = w / scale
    val nh = h / scale
    return ReelRect(x + (w - nw) / 2, y + (h - nh) / 2, nw, nh)
  }
}

data class ReelShot(val from: ReelRect, val to: ReelRect, val ease: String, val title: Boolean)
data class ReelTransition(val kind: String, val durS: Double)
data class ReelTitle(val text: String, val sub: String, val font: String, val durS: Double)
data class ReelOutro(val durS: Double, val color: String)

data class ReelBlock(
  val version: Int, val look: String, val shots: List<ReelShot>, val transitions: List<ReelTransition>,
  val title: ReelTitle?, val outro: ReelOutro?, val fadeInS: Double, val fadeOutS: Double,
  // Set on the phone only, never read from a plan: `safe` is the retry with no overlays at all (Reel.safe), and
  // `titleCard` says the first shot's photo is the baked title card (TitleCard.kt: blurred, darkened, words in it when safe).
  val safe: Boolean = false, val titleCard: Boolean = false,
)

object Reel {
  const val MAX_SHOTS = 41
  const val MAX_S = 180.0
  const val MIN_SHOT_S = 0.4
  const val TITLE_MAX = 40
  const val SUB_MAX = 40
  val EASES = setOf("linear", "out", "inout")
  val TRANSITIONS = setOf("cut", "dip-black", "dip-white", "crossfade", "slide", "zoom", "whip")
  val OVERLAY_KINDS = setOf("crossfade", "slide", "zoom", "whip")
  const val WHIP_LIFT = 0.25
  val FONTS = setOf("atkinson", "atkinson-bold", "playfair")
  val COLORS = setOf("black", "white")

  // ---- Timing ----------------------------------------------------------------------------------------------------

  fun ease(kind: String, t: Double): Double {
    val u = t.coerceIn(0.0, 1.0)
    return when (kind) {
      "linear" -> u
      "out" -> (1 - 2.0.pow(-10 * u)) / (1 - 2.0.pow(-10)) // exponential, scaled to end exactly at 1
      else -> if (u < 0.5) 4 * u * u * u else 1 - (-2 * u + 2).pow(3) / 2
    }
  }

  fun durations(plan: ComposePlan): List<Double> = plan.clips.map { it.outS - it.inS }

  fun starts(plan: ComposePlan): List<Double> {
    var at = 0.0
    return durations(plan).map { d -> at.also { at += d } }
  }

  fun total(plan: ComposePlan): Double = durations(plan).sum()

  fun rectAt(reel: ReelBlock, shot: Int, durS: Double, localS: Double): ReelRect {
    val s = reel.shots[shot]
    return s.from.lerp(s.to, ease(s.ease, localS / durS))
  }

  // Media3 hands an item's effects the time on the whole video (the item's start plus its own time). Should it hand the
  // item's own time instead, a time before the item's start can only be that, so it is read as such. Clamped to the item.
  fun localUs(presentationUs: Long, startUs: Long, durUs: Long): Long {
    val local = if (presentationUs >= startUs) presentationUs - startUs else presentationUs
    return local.coerceIn(0L, durUs)
  }

  fun micros(s: Double): Long = (s * 1_000_000).roundToLong()

  // ---- What a frame shows (reelFrameAt) ----------------------------------------------------------------------------

  // blur 1: the next photo's motion-blurred copy (the middle of a whip).
  data class Layer(val shot: Int, val rect: ReelRect, val alpha: Double, val dx: Double, val scale: Double, val blur: Double = 0.0)
  data class Tint(val color: String, val amount: Double)
  data class TitleState(val alpha: Double, val rise: Double)
  data class Frame(val base: Layer, val over: Layer?, val tint: Tint?, val title: TitleState?)

  // The frame of shot i at its own time local (seconds).
  fun frame(plan: ComposePlan, reel: ReelBlock, i: Int, localIn: Double): Frame {
    val dur = plan.clips[i].outS - plan.clips[i].inS
    val local = localIn.coerceIn(0.0, max(0.0, dur - 1e-9))
    var base = Layer(i, rectAt(reel, i, dur, local), 1.0, 0.0, 1.0)
    var over: Layer? = null
    var tint: Tint? = null
    val out = reel.transitions.getOrNull(i)
    val into = if (i > 0) reel.transitions.getOrNull(i - 1) else null
    if (out != null && out.durS > 0 && local > dur - out.durS) {
      val u = (local - (dur - out.durS)) / out.durS
      val next = Layer(i + 1, reel.shots[i + 1].from, 1.0, 0.0, 1.0)
      when (out.kind) {
        "crossfade" -> over = next.copy(alpha = ease("inout", u))
        "slide" -> over = next.copy(dx = 1 - ease("out", u))
        "zoom" -> {
          over = next.copy(alpha = ease("inout", u), scale = 1.3 - 0.3 * ease("out", u))
          base = base.copy(scale = 1 + 0.25 * ease("inout", u))
        }
        "whip" -> {
          over = next.copy(dx = 1 - ease("inout", u), blur = if (u > 0.15 && u < 0.85) 1.0 else 0.0)
          if (kotlin.math.abs(local - (dur - out.durS / 2)) < 1.0 / plan.fps) tint = Tint("white", WHIP_LIFT)
        }
        "dip-black", "dip-white" -> tint = Tint(if (out.kind == "dip-white") "white" else "black", min(1.0, 2 * u))
      }
    }
    if (into != null && (into.kind == "dip-black" || into.kind == "dip-white") && into.durS > 0 && local < into.durS / 2) {
      tint = Tint(if (into.kind == "dip-white") "white" else "black", 1 - local / (into.durS / 2))
    }
    val outro = reel.outro
    if (outro != null && i == plan.clips.size - 1 && local > dur - outro.durS) {
      val a = (local - (dur - outro.durS)) / outro.durS
      if (tint == null || a > tint.amount) tint = Tint(outro.color, ease("inout", a))
    }
    var title: TitleState? = null
    if (reel.title != null && i == 0) {
      val fadeS = min(0.4, dur / 4)
      val a = minOf(1.0, local / fadeS, (dur - local) / fadeS)
      title = TitleState(a.coerceIn(0.0, 1.0), 1 - ease("out", min(1.0, local / fadeS)))
    }
    return Frame(base, over, tint, title)
  }

  // The frame at time t on the whole reel.
  fun frameAt(plan: ComposePlan, reel: ReelBlock, t: Double): Frame {
    val starts = starts(plan)
    val time = t.coerceIn(0.0, total(plan) - 1e-9)
    var i = starts.size - 1
    while (i > 0 && starts[i] > time) i--
    return frame(plan, reel, i, time - starts[i])
  }

  // The music's gain at time t of the reel: fade in from the start, fade out to the music's end.
  fun musicGain(plan: ComposePlan, reel: ReelBlock?, t: Double): Double {
    val m = plan.music.firstOrNull() ?: return 1.0
    if (reel == null) return 1.0
    val len = m.outS - m.inS
    if (t < 0 || t > len) return 0.0
    val fin = if (reel.fadeInS > 0) min(1.0, t / reel.fadeInS) else 1.0
    val fout = if (reel.fadeOutS > 0) min(1.0, (len - t) / reel.fadeOutS) else 1.0
    return max(0.0, min(fin, fout))
  }

  // ---- Looks (LOOKS in reel-plan.ts) -------------------------------------------------------------------------------

  private val LUMA = doubleArrayOf(0.2126, 0.7152, 0.0722)
  private fun saturate(s: Double) = DoubleArray(12) { i -> val r = i / 4; val c = i % 4; if (c == 3) 0.0 else (1 - s) * LUMA[c] + if (r == c) s else 0.0 }
  private fun grade(m: DoubleArray, contrast: Double, gain: DoubleArray, lift: DoubleArray) = DoubleArray(12) { i ->
    val r = i / 4
    if (i % 4 == 3) (m[i] * contrast + 0.5 * (1 - contrast)) * gain[r] + lift[r] else m[i] * contrast * gain[r]
  }
  private fun round6(m: DoubleArray) = DoubleArray(m.size) { Math.round(m[it] * 1e6) / 1e6 }
  private fun d(vararg v: Double) = v

  // A 3x4 matrix on 0..1 RGB, row-major: r' = m0 r + m1 g + m2 b + m3.
  val LOOKS: Map<String, DoubleArray> = mapOf(
    "natural" to round6(saturate(1.0)),
    "warm" to round6(grade(saturate(1.05), 1.02, d(1.06, 1.0, 0.9), d(0.015, 0.005, 0.0))),
    "vivid" to round6(grade(saturate(1.3), 1.1, d(1.0, 1.0, 1.0), d(0.0, 0.0, 0.0))),
    "film" to round6(grade(saturate(0.82), 0.9, d(1.03, 1.0, 0.96), d(0.02, 0.02, 0.035))),
    "mono" to round6(grade(saturate(0.0), 1.08, d(1.0, 1.0, 1.0), d(0.0, 0.0, 0.0))),
  )

  // The look, then darkening (the title card's photo), then a dip or the ending toward black or white, as one
  // column-major 4x4 matrix for Media3's RgbMatrix (RGBA; the offsets sit in the last column).
  fun colourMatrix(look: String, darken: Double, tint: Tint?): FloatArray {
    val m = LOOKS[look] ?: LOOKS.getValue("natural")
    val a = tint?.amount?.coerceIn(0.0, 1.0) ?: 0.0
    val to = if (tint?.color == "white") 1.0 else 0.0
    val keep = darken * (1 - a)
    val out = FloatArray(16)
    for (r in 0 until 3) {
      for (c in 0 until 3) out[c * 4 + r] = (m[r * 4 + c] * keep).toFloat()
      out[12 + r] = (m[r * 4 + 3] * keep + to * a).toFloat()
    }
    out[15] = 1f
    return out
  }

  // ---- Media3 geometry ---------------------------------------------------------------------------------------------

  // A column-major 4x4 matrix on the photo's normalised device coordinates (x right, y up, -1..1) that brings the crop
  // to the whole frame. Presentation then stretches the frame to the output size, which the crop already has the shape of.
  fun cropMatrix(r: ReelRect): FloatArray {
    val m = FloatArray(16)
    m[0] = (1 / r.w).toFloat()
    m[5] = (1 / r.h).toFloat()
    m[10] = 1f
    m[12] = ((1 - 2 * r.x - r.w) / r.w).toFloat()
    m[13] = ((2 * r.y + r.h - 1) / r.h).toFloat()
    m[15] = 1f
    return m
  }

  // Where an overlay layer sits on the output frame: alpha, size (1 = the whole frame) and the centre's x in device
  // coordinates (a slide starts one frame width to the right, which is 2 in device coordinates).
  data class OverlayPlace(val alpha: Float, val scale: Float, val anchorX: Float)
  fun overlayPlace(l: Layer) = OverlayPlace(l.alpha.toFloat(), l.scale.toFloat(), (2 * l.dx).toFloat())

  // When overlays fail on a phone (the safe retry): every crossfade, slide or zoom becomes a dip to the ending's colour,
  // and the title's words are baked into the title card instead of laid over it, so the retry adds no overlay at all.
  fun safe(reel: ReelBlock): ReelBlock {
    val dip = if (reel.outro?.color == "white") "dip-white" else "dip-black"
    return reel.copy(transitions = reel.transitions.map { if (it.kind in OVERLAY_KINDS) it.copy(kind = dip) else it }, safe = true)
  }

  // Whether the reel lays anything over its photos (the next photo coming in, or the title's words), so a failure may be
  // the GPU's overlays and worth one retry without them.
  fun needsOverlays(reel: ReelBlock) = overlayShots(reel).isNotEmpty()

  // The overlays shot i gets: "next" (its transition out) and "title" (the words on the first shot). None when safe.
  fun overlays(reel: ReelBlock, i: Int): List<String> {
    if (reel.safe) return emptyList()
    val out = reel.transitions.getOrNull(i)
    return listOfNotNull(
      "next".takeIf { out != null && out.kind in OVERLAY_KINDS && out.durS > 0 },
      "title".takeIf { reel.title != null && i == 0 },
    )
  }

  private fun overlayShots(reel: ReelBlock) = reel.shots.indices.filter { overlays(reel, it).isNotEmpty() }

  // The next photo's bitmap is held only from LEAD_S before its transition to the shot's end, so a 40-photo reel keeps
  // one or two output-size bitmaps, not forty.
  const val LEAD_S = 0.5
  fun nextNeeded(plan: ComposePlan, reel: ReelBlock, i: Int, localS: Double): Boolean {
    val out = reel.transitions.getOrNull(i) ?: return false
    if ("next" !in overlays(reel, i)) return false
    val dur = plan.clips[i].outS - plan.clips[i].inS
    return localS >= dur - out.durS - LEAD_S
  }

  // ---- The title card ---------------------------------------------------------------------------------------------

  const val TITLE_DARKEN = 0.6 // the title card's photo, blurred, so the words read

  // How dark the shot's photo is drawn: the title shot is darkened in the colour matrix unless its card is baked dark.
  fun darken(reel: ReelBlock, i: Int): Double = if (reel.shots[i].title && !reel.titleCard) TITLE_DARKEN else 1.0

  // The plan with its title card in place: the first clip reads the baked card (already the crop at the output size, blurred
  // and darkened), so the first shot's move is re-expressed inside that crop.
  fun withTitleCard(plan: ComposePlan, reel: ReelBlock, cardUri: String): Pair<ComposePlan, ReelBlock> {
    if (reel.title == null || reel.shots.isEmpty() || !reel.shots[0].title) return plan to reel
    val s = reel.shots[0]
    fun inside(r: ReelRect) = ReelRect((r.x - s.from.x) / s.from.w, (r.y - s.from.y) / s.from.h, r.w / s.from.w, r.h / s.from.h)
    val full = ReelRect(0.0, 0.0, 1.0, 1.0)
    var to = inside(s.to)
    // Rounding can push the move a hair outside the card; keep it inside.
    to = ReelRect(to.x.coerceIn(0.0, 1 - to.w.coerceAtMost(1.0)), to.y.coerceIn(0.0, 1 - to.h.coerceAtMost(1.0)), to.w.coerceAtMost(1.0), to.h.coerceAtMost(1.0))
    val clips = plan.clips.toMutableList().also { it[0] = it[0].copy(uri = cardUri) }
    val shots = reel.shots.toMutableList().also { it[0] = s.copy(from = full, to = to) }
    val next = reel.copy(shots = shots, titleCard = true)
    return plan.copy(clips = clips, reel = next) to next
  }

  // ---- The trust boundary (reelProblem in reel-plan.ts) --------------------------------------------------------------

  fun problem(plan: ComposePlan, r: ReelBlock): String? {
    if (r.version != 1) return "version"
    if (r.look !in LOOKS) return "look"
    if (r.shots.size != plan.clips.size || r.transitions.size != max(0, plan.clips.size - 1)) return "lengths"
    if (plan.clips.size > MAX_SHOTS) return "too many shots"
    var total = 0.0
    for (c in plan.clips) {
      if (!c.still || c.outS - c.inS < MIN_SHOT_S - 1e-9) return "shot too short"
      total += c.outS - c.inS
    }
    if (total > MAX_S + 1e-6) return "too long"
    for (s in r.shots) {
      if (s.ease !in EASES) return "ease"
      for (q in listOf(s.from, s.to)) {
        if (!listOf(q.x, q.y, q.w, q.h).all { it.isFinite() }) return "rect"
        if (q.w <= 0 || q.h <= 0 || q.x < -1e-4 || q.y < -1e-4 || q.x + q.w > 1 + 1e-4 || q.y + q.h > 1 + 1e-4) return "rect outside"
      }
    }
    for ((i, t) in r.transitions.withIndex()) {
      if (t.kind !in TRANSITIONS) return "transition"
      if (!t.durS.isFinite() || t.durS < 0 || t.durS > 0.5 * min(plan.clips[i].outS, plan.clips[i + 1].outS) + 1e-6) return "transition too long"
    }
    r.title?.let {
      if (it.text.isEmpty() || it.text.length > TITLE_MAX || it.sub.length > SUB_MAX || it.font !in FONTS || !r.shots[0].title) return "title"
      if (it.text.any { ch -> ch.isISOControl() } || it.sub.any { ch -> ch.isISOControl() }) return "title"
    }
    r.outro?.let { if (it.color !in COLORS || !it.durS.isFinite() || it.durS < 0 || it.durS > plan.clips.last().outS + 1e-6) return "outro" }
    if (!r.fadeInS.isFinite() || !r.fadeOutS.isFinite() || r.fadeInS < 0 || r.fadeOutS < 0 || r.fadeInS + r.fadeOutS > total + 1e-6) return "fades"
    return null
  }
}
