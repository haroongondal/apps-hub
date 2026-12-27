package expo.modules.designmedia.core

import java.security.MessageDigest
import kotlin.math.min
import kotlin.math.roundToInt

// What a reel photo's copy is made of: `area` of the photo (without its black bars), turned clockwise, and with `fit` shown
// whole in a frame of that size over a blurred copy of itself. packages/media-core/src/reel-flow.ts asks for it (CopyAsk).
data class CopyRequest(val turn: Int, val area: FaceBox?, val fit: Pair<Int, Int>?)

const val COPY_MAX_SIDE = 4096

// null for anything the app would not have asked for.
fun copyRequest(turn: Int, area: List<Double>?, fitW: Int, fitH: Int): CopyRequest? {
  if (turn !in setOf(0, 90, 180, 270)) return null
  val box = area?.let { a ->
    if (a.size != 4 || a.any { !it.isFinite() }) return null
    FaceBox(a[0], a[1], a[2], a[3]).takeIf { it.x >= 0 && it.y >= 0 && it.w > 0 && it.h > 0 && it.x + it.w <= 1.0001 && it.y + it.h <= 1.0001 } ?: return null
  }
  if (fitW == 0 && fitH == 0) return CopyRequest(turn, box, null)
  if (fitW !in 16..COPY_MAX_SIDE || fitH !in 16..COPY_MAX_SIDE) return null
  return CopyRequest(turn, box, fitW to fitH)
}

// Left, top, right and bottom of a w x h picture shown whole in the middle of a frame.
fun contained(w: Int, h: Int, frameW: Int, frameH: Int): IntArray {
  val k = min(frameW.toDouble() / w, frameH.toDouble() / h)
  val x = ((frameW - w * k) / 2).roundToInt()
  val y = ((frameH - h * k) / 2).roundToInt()
  return intArrayOf(x, y, frameW - x, frameH - y)
}

// The copy's file. The photo's modified time is in it, so an edited photo is copied again.
fun copyName(uri: String, modified: Long, ask: CopyRequest): String =
  MessageDigest.getInstance("SHA-256").digest("$uri|$modified|$ask".toByteArray()).joinToString("") { "%02x".format(it) }.take(32) + ".jpg"

private const val COPIES_KEPT = 80 // two reels of the most photos
private const val COPY_IN_USE_MS = 3_600_000L

// The oldest copies past COPIES_KEPT, but never one used in the last hour: a reel being made or shown may still read it.
fun copiesToDelete(files: List<Pair<String, Long>>, now: Long): List<String> =
  files.sortedByDescending { it.second }.drop(COPIES_KEPT).filter { now - it.second > COPY_IN_USE_MS }.map { it.first }
