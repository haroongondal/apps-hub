package expo.modules.haloengine.android

import android.content.Context
import android.graphics.PixelFormat
import android.hardware.input.InputManager
import android.os.SystemClock
import android.provider.Settings
import android.view.WindowManager
import expo.modules.haloengine.core.FlashDecision
import expo.modules.haloengine.core.OverlayPower
import expo.modules.haloengine.core.Pattern
import expo.modules.haloengine.core.Settings as HaloSettings

/** One full-screen, touch-through overlay window hosting the [EdgeView]. */
class EdgeOverlay(
  private val ctx: Context,
  private val source: EdgeView.Source,
) {
  private val wm = ctx.getSystemService(WindowManager::class.java)
  private var view: EdgeView? = null
  private var power: OverlayPower? = null
  private var hidden = false
  private var resting = false

  val attached get() = view != null

  /** Adds the window; false when it could not (no overlay access yet, or a bad token), so the caller can retry later. */
  fun add(): Boolean {
    if (!Settings.canDrawOverlays(ctx)) {
      ProbeLog.log(ctx, "overlay", "window add skipped: no overlay access")
      return false
    }
    return try {
      val maxOpacity = ctx.getSystemService(InputManager::class.java).maximumObscuringOpacityForTouch
      val v = EdgeView(ctx, source)
      val p = OverlayPower(v) { source.animate(SystemClock.uptimeMillis()) }
      p.hidden = hidden
      p.resting = resting
      v.onSettled = p::sync
      val lp = WindowManager.LayoutParams(
        WindowManager.LayoutParams.MATCH_PARENT,
        WindowManager.LayoutParams.MATCH_PARENT,
        WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
        WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE or WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN or WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS,
        PixelFormat.TRANSLUCENT,
      ).apply {
        layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS
        // Cover the whole display, including under the status and navigation bars.
        fitInsetsTypes = 0
        fitInsetsSides = 0
        // Android 12+ drops touches that pass through another app's overlay above this opacity, so a full-screen overlay at alpha 1.0 blocks every tap.
        alpha = minOf(0.8f, maxOpacity)
      }
      ProbeLog.log(ctx, "overlay", "window alpha=${lp.alpha} maxObscuringOpacityForTouch=$maxOpacity")
      wm.addView(v, lp)
      view = v
      power = p
      val max = wm.maximumWindowMetrics.bounds
      ProbeLog.log(ctx, "overlay", "window added screen=${max.width()}x${max.height()}")
      true
    } catch (e: Exception) {
      ProbeLog.log(ctx, "overlay", "window add FAILED ${e.javaClass.name}: ${e.message}")
      false
    }
  }

  fun apply(s: HaloSettings, pattern: Pattern, colors: IntArray) {
    view?.apply(s, pattern, colors)
  }

  fun setColors(colors: IntArray) {
    view?.setColors(colors)
  }

  fun kick() {
    power?.kick()
  }

  /** A hide rule matched: the view goes GONE and its frame loop stops; the window and the audio tap stay. */
  fun setHidden(h: Boolean) {
    hidden = h
    power?.hidden = h
  }

  /** The screen went off or the always-on screen shows. */
  fun setResting(r: Boolean) {
    resting = r
    power?.resting = r
  }

  fun flash(d: FlashDecision, colour: Int) {
    power?.show()
    view?.flash(d, colour)
  }

  fun remove() {
    view?.let { v ->
      v.stop()
      runCatching { wm.removeView(v) }.onFailure { ProbeLog.log(ctx, "overlay", "remove FAILED ${it.javaClass.name}: ${it.message}") }
    }
    view = null
    power = null
    ProbeLog.log(ctx, "overlay", "window removed")
  }
}
