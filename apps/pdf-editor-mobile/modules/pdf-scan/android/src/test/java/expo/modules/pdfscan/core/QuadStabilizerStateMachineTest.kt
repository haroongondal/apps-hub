package expo.modules.pdfscan.core

import org.junit.Assert.fail
import org.junit.Test

/**
 * Seeded state machine over the Scan screen's auto-capture (QuadStabilizer): random camera frames (the same page jittering, a drift,
 * another page, no page, a blurry frame, focus hunting), random frame gaps and stalls, the auto-capture switch going on and off, a
 * manual shutter tap and a reset. Invariants after every frame:
 * - an automatic shot fires only with auto-capture on, on a frame that shows a page, is in focus and is sharp;
 * - only after the page has held still (no drift past the share, never lost) for the hold time;
 * - exactly when the page has held still, in focus and sharp, for the hold time: the time counts only over frames in focus and sharp
 *   (a blurry or focus-hunting frame pauses it), and the ring shows that time;
 * - once per page: after a shot nothing fires again until the page changed, was gone long enough, or the screen reset;
 * - the hint says captured exactly while the shot's cool-down lasts; the ring stays in 0..1 and is empty with auto-capture off;
 * - with no page past the lost window and no cool-down, the screen shows no outline and says it is searching.
 */
class QuadStabilizerStateMachineTest {
  private class Rng(seed: Long) {
    private var s = seed * 6364136223846793005L + 1442695040888963407L
    fun next(): Long {
      s = s xor (s shl 13); s = s xor (s ushr 7); s = s xor (s shl 17)
      return s
    }
    fun int(n: Int) = ((next() ushr 1) % n).toInt()
    fun chance(p: Int) = int(100) < p
  }

  private val cfg = StabilizerConfig()
  private val base = doubleArrayOf(0.2, 0.2, 0.8, 0.2, 0.8, 0.8, 0.2, 0.8)
  private fun det(dx: Double, sharp: Double, thumb: Int) =
    Detection(DoubleArray(8) { if (it % 2 == 0) base[it] + dx else base[it] }, 4.0 / 3, sharp, ByteArray(32 * 32) { thumb.toByte() })

  @Test fun autoCaptureKeepsItsRulesUnderRandomFrames() {
    for (seed in 1L..1500L) runSeed(seed, 300)
  }

  private fun runSeed(seed: Long, frames: Int) {
    val r = Rng(seed)
    var now = 0L
    val stab = QuadStabilizer(cfg) { now }
    val log = ArrayDeque<String>()
    // The model: what the rules say, kept apart from the stabilizer's own fields.
    var prev: Detection? = null
    var streakStart = -1L // since when the page has been seen without a drift or a loss
    var lastSeen = -1L
    var armed = true // false from a shot until the page changes, goes missing long enough, or a reset
    var reference: Detection? = null
    var cooling = false
    var auto = r.chance(70)
    var pageX = 0.0
    var pageThumb = 100
    var held = 0L // time the page has held still over frames in focus and sharp, since the last frame before them
    var lastFrame = -1L
    for (f in 0 until frames) {
      now += if (r.chance(5)) 250L + r.int(400) else 10L + r.int(60)
      when {
        r.chance(2) -> { auto = !auto; log += "auto=$auto" }
        r.chance(1) -> { stab.reset(); prev = null; streakStart = -1; armed = true; cooling = false; reference = null; held = 0; lastFrame = -1; log += "reset" }
        r.chance(1) -> {
          stab.manualCapture(prev)
          armed = false; cooling = true; reference = prev; lastSeen = now; streakStart = -1; held = 0
          log += "manual"
        }
        r.chance(3) -> { pageX = (r.int(7) - 3) * 0.1; pageThumb = if (r.chance(50)) 100 else 220; log += "new page x=$pageX thumb=$pageThumb" }
      }
      val focused = !r.chance(10)
      val d = when {
        r.chance(12) -> null
        else -> det(pageX + (if (r.chance(8)) 0.05 else r.int(5) * 0.0005), if (r.chance(10)) 20.0 else 150.0, pageThumb)
      }
      val step = stab.update(d, focused, auto)
      log += "t=$now det=${d?.let { "x=${"%.4f".format(it.quad[0] - 0.2)} sharp=${it.sharpness} thumb=${it.thumb[0].toInt() and 0xFF}" }} focused=$focused auto=$auto -> fire=${step.fire} hint=${step.hint} steady=${"%.2f".format(step.steady)}"
      if (log.size > 14) log.removeFirst()
      fun check(ok: Boolean, what: String) {
        if (!ok) fail("seed=$seed frame=$f: $what\n${log.joinToString("\n")}")
      }

      // The model's view of this frame.
      val dt = if (lastFrame < 0) 0L else now - lastFrame
      lastFrame = now
      if (cooling) {
        if (d == null) {
          if (now - lastSeen >= cfg.rearmMissingMs) { cooling = false; armed = true; prev = null; streakStart = -1; held = 0 }
        } else {
          val ref = reference
          val changed = ref == null || Quads.maxCornerShareOfDiagonal(d.quad, ref.quad, d.aspect) > cfg.rearmMoveShare ||
            d.thumb.indices.sumOf { kotlin.math.abs((d.thumb[it].toInt() and 0xFF) - (ref.thumb[it].toInt() and 0xFF)).toLong() }.toDouble() / d.thumb.size / 255 >= cfg.rearmThumbDiff
          lastSeen = now
          if (changed) { cooling = false; armed = true; prev = null; streakStart = -1; held = 0 }
        }
      }
      if (!cooling) {
        if (d == null) {
          if (!(streakStart >= 0 && now - lastSeen <= cfg.lostMs)) { prev = null; streakStart = -1; held = 0 }
        } else {
          val p = prev
          if (streakStart < 0 || p == null || Quads.maxCornerShareOfDiagonal(d.quad, p.quad, d.aspect) > cfg.driftShare) {
            streakStart = now
            held = 0
          } else if (focused && d.sharpness >= cfg.minSharpness) {
            held += dt
          }
          prev = d
          lastSeen = now
        }
      }

      check(!step.fire || auto, "fired with auto-capture off")
      check(!step.fire || (d != null && focused && d.sharpness >= cfg.minSharpness), "fired on a frame that is missing, out of focus or blurry")
      check(!step.fire || (streakStart >= 0 && now - streakStart >= cfg.holdMs), "fired before the page held still for ${cfg.holdMs} ms (held since $streakStart)")
      check(!step.fire || armed, "fired twice on the same page")
      check(step.steady in 0.0..1.0, "ring out of range")
      check(auto || step.steady == 0.0, "ring shown with auto-capture off")
      val wantFire = !cooling && d != null && auto && focused && d.sharpness >= cfg.minSharpness && held >= cfg.holdMs
      check(step.fire == wantFire, "fire=${step.fire}, want $wantFire (held $held ms in focus and sharp)")
      if (!step.fire && !cooling) {
        val ring = if (auto) (held.toDouble() / cfg.holdMs).coerceIn(0.0, 1.0) else 0.0
        check(step.steady == ring, "ring ${step.steady}, want $ring (held $held ms)")
      }
      if (step.fire) { armed = false; cooling = true; reference = d; streakStart = -1; held = 0 }
      check((step.hint == ScanHint.CAPTURED) == cooling, "hint ${step.hint} while cooling=$cooling")
      if (!cooling && d == null && streakStart < 0) check(step.quad == null && step.hint == ScanHint.SEARCHING, "an outline with no page")
    }
  }
}
