package expo.modules.haloengine.android

import android.app.AlarmManager
import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.RectF
import android.os.BatteryManager
import android.text.format.DateFormat
import android.view.View
import expo.modules.haloengine.core.BurnIn
import expo.modules.haloengine.core.DrawList
import expo.modules.haloengine.core.Face
import expo.modules.haloengine.core.FaceDesign
import expo.modules.haloengine.core.FaceInput
import expo.modules.haloengine.core.FaceOptions
import expo.modules.haloengine.core.Faces
import expo.modules.haloengine.core.Theme
import expo.modules.haloengine.core.tickMs
import expo.modules.haloengine.core.timeText
import java.time.LocalDate
import java.util.Calendar
import java.util.Locale
import java.util.TimeZone

// The face is rebuilt once per minute (per second with seconds on), never per frame; onDraw only shifts and paints it.
class FaceView(ctx: Context) : View(ctx) {
  private val painter = OpPainter(ctx)
  private val list = DrawList()
  private var face: Face = Faces.create("")
  private val input = FaceInput(0, 0, 0, "", 0, false, null, intArrayOf(0xFFFFFFFF.toInt()), 0f, 0f, 0f, 0f, FaceOptions())
  private val now = Calendar.getInstance()
  private val alarm = Calendar.getInstance()
  private val shift = FloatArray(2)
  private val maxShiftPx = 12 * resources.displayMetrics.density
  private val battery = ctx.getSystemService(BatteryManager::class.java)
  private val alarms = ctx.getSystemService(AlarmManager::class.java)
  private val tick = Runnable { update() }
  private var design: FaceDesign? = null
  private var picture: Bitmap? = null
  private val picturePaint = Paint(Paint.FILTER_BITMAP_FLAG)

  fun apply(theme: Theme, colours: IntArray) {
    face = Faces.of(theme, maxShiftPx)
    design = theme.design
    input.options = theme.faceOptions
    input.colours = colours
    update()
  }

  /** The picture of a designed face, drawn here and not in a view of its own so that it always moves with the parts on it. dim: 0 as made, 0.9 nearly black. */
  fun setPicture(bmp: Bitmap, dim: Double) {
    picture = bmp
    picturePaint.alpha = ((1 - dim) * 255).toInt()
    invalidate()
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    update()
  }

  override fun onDetachedFromWindow() {
    removeCallbacks(tick)
    super.onDetachedFromWindow()
  }

  override fun onSizeChanged(w: Int, h: Int, ow: Int, oh: Int) = update()

  private fun update() {
    removeCallbacks(tick)
    if (!isAttachedToWindow || width == 0 || height == 0) return
    val ms = System.currentTimeMillis()
    // A Calendar keeps the zone it was made in; an always-on screen that stays up through a time zone change follows the new one.
    now.timeZone = TimeZone.getDefault()
    alarm.timeZone = now.timeZone
    now.timeInMillis = ms
    val o = input.options
    input.hour = now.get(Calendar.HOUR_OF_DAY)
    input.minute = now.get(Calendar.MINUTE)
    input.second = now.get(Calendar.SECOND)
    input.epochDay = LocalDate.of(now.get(Calendar.YEAR), now.get(Calendar.MONTH) + 1, now.get(Calendar.DAY_OF_MONTH)).toEpochDay()
    input.dateText = DateFormat.format(DateFormat.getBestDateTimePattern(Locale.getDefault(), "EEEdMMM"), now).toString()
    // Integer.MIN_VALUE (or anything outside 0..100) means the level is unknown; -1 leaves the percent out.
    input.batteryPct = battery?.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY)?.takeIf { it in 0..100 } ?: -1
    input.charging = PowerWatch.pluggedNow(context)
    input.alarmText = if (o.alarm) alarms?.nextAlarmClock?.let {
      alarm.timeInMillis = it.triggerTime
      timeText(alarm.get(Calendar.HOUR_OF_DAY), alarm.get(Calendar.MINUTE), o.h24)
    } else null
    // Twice the burn-in reach keeps shifted content clear of rounded corners and the cutout.
    val inset = if (face.fullBleed) 0f else 2 * maxShiftPx
    input.left = paddingLeft + inset
    input.top = paddingTop + inset
    input.right = width - paddingRight - inset
    input.bottom = height - paddingBottom - inset
    list.clear()
    face.draw(input, list)
    invalidate()
    val period = face.tickMs(o)
    postDelayed(tick, period - ms % period)
  }

  override fun onDraw(canvas: Canvas) {
    BurnIn.offset(System.currentTimeMillis(), maxShiftPx, shift)
    canvas.save()
    canvas.translate(shift[0], shift[1])
    picture?.let { p -> design?.let { canvas.drawBitmap(p, null, it.frame(width, height, maxShiftPx), picturePaint) } }
    for (i in 0 until list.opCount) painter.draw(canvas, null, list, i, 1f)
    canvas.restore()
  }
}

/** Where the picture of a designed face goes on a screen of w x h px; its parts are placed by the same FacePlace. */
internal fun FaceDesign.frame(screenW: Int, screenH: Int, drift: Float): RectF =
  place(screenW.toFloat(), screenH.toFloat(), drift).let { RectF(it.left, it.top, it.left + w * it.scale, it.top + h * it.scale) }
