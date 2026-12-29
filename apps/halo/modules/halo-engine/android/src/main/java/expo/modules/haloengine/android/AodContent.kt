package expo.modules.haloengine.android

import android.app.KeyguardManager
import android.content.Context
import android.content.pm.PackageManager
import android.graphics.BitmapFactory
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.media.MediaMetadata
import android.media.session.MediaController
import android.media.session.PlaybackState
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.text.TextUtils
import android.view.GestureDetector
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.Window
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.view.WindowManager
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import expo.modules.haloengine.core.AodAction
import expo.modules.haloengine.core.AodGestures
import expo.modules.haloengine.core.AodScreen
import expo.modules.haloengine.core.BurnIn
import expo.modules.haloengine.core.ChargeEffect
import expo.modules.haloengine.core.ColorSource
import expo.modules.haloengine.core.DotKind
import expo.modules.haloengine.core.DotKinds
import expo.modules.haloengine.core.DotSystemState
import expo.modules.haloengine.core.FaceDesign
import expo.modules.haloengine.core.FlashDecision
import expo.modules.haloengine.core.LinkSurfaces
import expo.modules.haloengine.core.Patterns
import expo.modules.haloengine.core.PocketTimer
import expo.modules.haloengine.core.RandomMotion
import expo.modules.haloengine.core.Settings
import expo.modules.haloengine.core.SpectrumFrame
import expo.modules.haloengine.core.Theme
import java.util.concurrent.Executors

class AodContent(
  ctx: Context,
  private val theme: Theme,
  private val settings: Settings,
  private val preview: Boolean,
  private val onLeave: () -> Unit,
  private val onPocket: () -> Unit = {},
) : FrameLayout(ctx) {
  private val main = Handler(Looper.getMainLooper())
  private val dp = resources.displayMetrics.density
  private val worker = Executors.newSingleThreadExecutor()
  private var colourGen = 0
  private val palette = theme.colours.palette.mapNotNull { runCatching { Color.parseColor(it) }.getOrNull() }.toIntArray()
    .takeIf { it.isNotEmpty() } ?: intArrayOf(Color.WHITE)

  private val frame = SpectrumFrame(FloatArray(BANDS), 0f, false)
  // shortcut: the theme's edge moves by itself (random motion), not with the music; feed it the service's spectrum if owners ask.
  private val source = object : EdgeView.Source {
    override fun animate(nowMs: Long) = theme.edge.on
    override fun spectrum(nowMs: Long): SpectrumFrame {
      RandomMotion.alwaysOn(frame, nowMs)
      return frame
    }
  }

  private val content = FrameLayout(ctx)
  private val photo = ImageView(ctx).apply { scaleType = ImageView.ScaleType.CENTER_CROP; visibility = GONE }
  private val dim = View(ctx).apply { setBackgroundColor(Color.BLACK); alpha = theme.dim.toFloat(); visibility = GONE }
  private val edge = EdgeView(ctx, source).apply { frameIntervalMs = AodScreen.EDGE_FRAME_MS }
  private val face = FaceView(ctx)
  private val dots = DotsView(ctx).apply { if (!settings.aod.dots.on) visibility = GONE }
  private val icons = LinearLayout(ctx).apply { gravity = Gravity.CENTER }
  // A face made in Design Editor: it fills the screen, and the icon row goes where the person put it (nowhere without that part).
  private val design = theme.design?.takeIf { theme.face == FaceDesign.FACE }
  private val iconPart = design?.parts?.firstOrNull { it.kind == "icons" }
  private var iconPx = 28 * dp
  private var iconX = 0f
  private var iconY = 0f
  private val art = ImageView(ctx).apply { scaleType = ImageView.ScaleType.CENTER_CROP; clipToOutline = true }
  private val title = text(16f, 0xEEFFFFFF.toInt())
  private val artist = text(13f, 0x99FFFFFF.toInt())
  private val card = LinearLayout(ctx).apply {
    orientation = LinearLayout.HORIZONTAL
    gravity = Gravity.CENTER_VERTICAL
    visibility = GONE
    background = GradientDrawable().apply { cornerRadius = 20 * dp; setColor(0x26FFFFFF) }
    setPadding((12 * dp).toInt(), (10 * dp).toInt(), (16 * dp).toInt(), (10 * dp).toInt())
  }
  private val linksBox = LinearLayout(ctx).apply {
    orientation = LinearLayout.VERTICAL
    gravity = Gravity.CENTER_HORIZONTAL
    visibility = GONE
  }
  private val linksHook: () -> Unit = { showLinks() }
  private val lower = LinearLayout(ctx).apply {
    orientation = LinearLayout.VERTICAL
    gravity = Gravity.CENTER_HORIZONTAL
    setPadding((32 * dp).toInt(), 0, (32 * dp).toInt(), (40 * dp).toInt())
  }

  private val watch = MediaWatch(ctx, ::onMedia) {}
  private val power = PowerWatch(ctx, ::onPower)
  private var controller: MediaController? = null
  private val mediaCallback = object : MediaController.Callback() {
    override fun onPlaybackStateChanged(state: PlaybackState?) = showCard()
    override fun onMetadataChanged(metadata: MediaMetadata?) {
      showCard()
      if (theme.colours.source == ColorSource.ALBUM_ART) deriveColours()
    }
    override fun onSessionDestroyed() = setController(null)
  }

  private val sensors = ctx.getSystemService(SensorManager::class.java)
  private var pocket = false
  private val pocketTimer = PocketTimer()
  private val pocketEnd = Runnable { if (pocketTimer.ended(SystemClock.uptimeMillis())) onPocket() }
  private val proximity = object : SensorEventListener {
    override fun onSensorChanged(e: SensorEvent) = setPocket(AodScreen.near(e.values[0], e.sensor.maximumRange))
    override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) = Unit
  }
  private val iconsHook: () -> Unit = {
    showIcons()
    showDots()
  }

  private val shift = FloatArray(2)
  private val burnIn = object : Runnable {
    override fun run() {
      val now = System.currentTimeMillis()
      BurnIn.offset(now, 12 * dp, shift)
      lower.translationX = shift[0]
      lower.translationY = shift[1]
      photo.translationX = shift[0]
      photo.translationY = shift[1]
      moveIcons()
      dots.translationX = shift[0] / 2
      dots.translationY = shift[1] / 2
      if (power.refreshAlarm()) showDots()
      main.postDelayed(this, 60_000L - now % 60_000L)
    }
  }

  private val gestures = GestureDetector(ctx, object : GestureDetector.SimpleOnGestureListener() {
    override fun onDown(e: MotionEvent) = true
    override fun onDoubleTap(e: MotionEvent) = act(AodGestures.doubleTap(pocket))
    override fun onSingleTapConfirmed(e: MotionEvent) = act(AodGestures.singleTap(onCard(e), pocket, preview))
    override fun onFling(e1: MotionEvent?, e2: MotionEvent, vx: Float, vy: Float): Boolean {
      val start = e1 ?: return false
      return act(AodGestures.fling(onCard(start), pocket, e2.x - start.x, e2.y - start.y, 48 * dp))
    }
  })

  init {
    setBackgroundColor(Color.BLACK)
    val match = LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT)
    val texts = LinearLayout(ctx).apply {
      orientation = LinearLayout.VERTICAL
      addView(title)
      addView(artist)
    }
    card.addView(art, LinearLayout.LayoutParams((48 * dp).toInt(), (48 * dp).toInt()).apply { marginEnd = (12 * dp).toInt() })
    card.addView(texts, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))
    art.background = GradientDrawable().apply { cornerRadius = 10 * dp; setColor(0x33FFFFFF) }
    lower.addView(linksBox, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply { bottomMargin = (16 * dp).toInt() })
    if (design == null) lower.addView(icons, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT))
    lower.addView(card, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply { topMargin = (16 * dp).toInt() })
    if (design == null) {
      val column = LinearLayout(ctx).apply {
        orientation = LinearLayout.VERTICAL
        addView(face, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f))
        addView(lower, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT))
      }
      content.addView(photo, match)
      content.addView(dim, LayoutParams(match))
      content.addView(edge, LayoutParams(match))
      content.addView(column, LayoutParams(match))
    } else {
      // The face draws the picture too, so the edge lights go above it.
      content.addView(face, match)
      content.addView(edge, LayoutParams(match))
      if (iconPart != null) content.addView(icons, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT))
      content.addView(lower, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT, Gravity.BOTTOM))
    }
    content.addView(dots, LayoutParams(match))
    addView(content, LayoutParams(match))
    edge.apply(settings, Patterns.create(theme.edge.pattern), palette)
    edge.addOnLayoutChangeListener { _, _, _, _, _, _, _, _, _ -> if (theme.edge.on && !pocket) edge.kick() }
    face.apply(theme, palette)
    card.contentDescription = "Music. Tap to play or pause, swipe left for the next track, right for the previous."
  }

  fun flash(d: FlashDecision, colour: Int) {
    if (!pocket) edge.flash(d, colour)
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    // Power first: watch.start() reports a playing session at once, and that first dots row must already know the charger.
    power.start()
    watch.start()
    if (!preview) sensors?.getDefaultSensor(Sensor.TYPE_PROXIMITY)?.let { sensors.registerListener(proximity, it, SensorManager.SENSOR_DELAY_NORMAL, main) }
    NotifyFlash.onIcons = iconsHook
    Links.onChange = linksHook
    showIcons()
    showLinks()
    Links.ensureFresh(context)
    showDots()
    burnIn.run()
    deriveColours()
    if (theme.photo) loadPhoto()
  }

  override fun onSizeChanged(w: Int, h: Int, ow: Int, oh: Int) {
    super.onSizeChanged(w, h, ow, oh)
    val k = BurnIn.cover(w.toFloat(), h.toFloat(), 12 * dp)
    photo.scaleX = k
    photo.scaleY = k
    val p = iconPart ?: return
    val at = design!!.place(w.toFloat(), h.toFloat(), 12 * dp)
    iconPx = (p.size * design.w).toFloat() * at.scale
    iconX = at.left + (p.x * design.w).toFloat() * at.scale - w / 2f
    iconY = at.top + (p.y * design.h).toFloat() * at.scale - iconPx * FaceDesign.CELL.toFloat() / 2f
    moveIcons()
    post { showIcons() } // not in the middle of the layout that brought this size
  }

  /** The icon row of a design drifts with its picture; in every other face it is part of `lower`. */
  private fun moveIcons() {
    if (iconPart == null) return
    icons.translationX = iconX + shift[0]
    icons.translationY = iconY + shift[1]
  }

  override fun onDetachedFromWindow() {
    main.removeCallbacks(burnIn)
    main.removeCallbacks(pocketEnd)
    if (NotifyFlash.onIcons === iconsHook) NotifyFlash.onIcons = null
    if (Links.onChange === linksHook) Links.onChange = null
    sensors?.unregisterListener(proximity)
    power.stop()
    setController(null)
    watch.stop()
    edge.stop()
    colourGen++
    worker.shutdownNow()
    super.onDetachedFromWindow()
  }

  override fun onTouchEvent(e: MotionEvent): Boolean {
    gestures.onTouchEvent(e)
    return true
  }

  private fun act(a: AodAction): Boolean {
    val tc = controller?.transportControls
    when (a) {
      AodAction.NONE -> return false
      AodAction.LEAVE -> onLeave()
      AodAction.PLAY_PAUSE -> if (controller?.playbackState?.state == PlaybackState.STATE_PLAYING) tc?.pause() else tc?.play()
      AodAction.NEXT -> tc?.skipToNext()
      AodAction.PREVIOUS -> tc?.skipToPrevious()
    }
    return true
  }

  private val loc = IntArray(2)
  private val cardLoc = IntArray(2)

  private fun onCard(e: MotionEvent): Boolean {
    if (card.visibility != VISIBLE) return false
    getLocationInWindow(loc)
    card.getLocationInWindow(cardLoc)
    val x = e.x + loc[0] - cardLoc[0]
    val y = e.y + loc[1] - cardLoc[1]
    return x >= 0 && y >= 0 && x < card.width && y < card.height
  }

  private fun setPocket(near: Boolean) {
    if (near == pocket) return
    pocket = near
    pocketTimer.update(near, SystemClock.uptimeMillis())
    main.removeCallbacks(pocketEnd)
    if (near) main.postDelayed(pocketEnd, AodScreen.POCKET_END_MS)
    content.visibility = if (near) GONE else VISIBLE
    if (near) edge.stop() else if (theme.edge.on) edge.kick()
  }

  // A paused track keeps its card (so a tap can resume it) until its session ends.
  private fun onMedia() {
    showDots()
    val c = watch.playing ?: return
    if (c.sessionToken != controller?.sessionToken) setController(c)
  }

  private fun setController(c: MediaController?) {
    controller?.unregisterCallback(mediaCallback)
    controller = c
    c?.registerCallback(mediaCallback, main)
    showCard()
    if (theme.colours.source == ColorSource.ALBUM_ART) deriveColours()
  }

  private fun showCard() {
    val c = controller
    val meta = c?.metadata
    if (c == null) {
      card.visibility = GONE
      return
    }
    title.text = meta?.getString(MediaMetadata.METADATA_KEY_TITLE) ?: ""
    artist.text = meta?.getString(MediaMetadata.METADATA_KEY_ARTIST) ?: meta?.getString(MediaMetadata.METADATA_KEY_ALBUM) ?: ""
    art.setImageBitmap(ART_KEYS.firstNotNullOfOrNull { meta?.getBitmap(it) })
    card.alpha = if (c.playbackState?.state == PlaybackState.STATE_PLAYING) 1f else 0.6f
    card.visibility = VISIBLE
  }

  private fun onPower(pluggedIn: Boolean) {
    showDots()
    if (pluggedIn && settings.aod.chargeEffect == ChargeEffect.SWEEP) flash(CHARGE_SWEEP, DotKind.CHARGING.colour)
  }

  private fun showDots() {
    val d = settings.aod.dots
    if (!d.on) return
    val system = DotSystemState(power.charging, power.lowBattery, power.alarmSoon, watch.playing != null)
    dots.set(DotKinds.dots(NotifyFlash.groups(), system, d.kinds), d.count)
  }

  private fun showIcons() {
    icons.removeAllViews()
    val pm = context.packageManager
    val cellPx = (iconPx * FaceDesign.CELL).toInt()
    for (ic in NotifyFlash.icons().take(if (iconPart != null) design!!.iconsThatFit(iconPart) else Int.MAX_VALUE)) {
      val drawable = runCatching { pm.getApplicationIcon(ic.pkg) }.getOrNull() ?: continue
      val label = runCatching { pm.getApplicationLabel(pm.getApplicationInfo(ic.pkg, PackageManager.ApplicationInfoFlags.of(0))) }.getOrDefault(ic.pkg)
      val cell = FrameLayout(context).apply { contentDescription = "$label, ${ic.count} notification${if (ic.count == 1) "" else "s"}" }
      cell.addView(ImageView(context).apply { setImageDrawable(drawable) }, LayoutParams(iconPx.toInt(), iconPx.toInt(), Gravity.CENTER))
      if (ic.count > 1) {
        cell.addView(
          text(10f, Color.BLACK).apply {
            text = if (ic.count > 9) "9+" else ic.count.toString()
            gravity = Gravity.CENTER
            minWidth = (16 * dp).toInt()
            background = GradientDrawable().apply { cornerRadius = 8 * dp; setColor(Color.WHITE) }
          },
          LayoutParams(LayoutParams.WRAP_CONTENT, (16 * dp).toInt(), Gravity.TOP or Gravity.END),
        )
      }
      icons.addView(cell, LinearLayout.LayoutParams(cellPx, cellPx).apply { if (iconPart == null) { marginStart = (4 * dp).toInt(); marginEnd = (4 * dp).toInt() } })
    }
  }

  private fun showLinks() {
    // The real always-on screen only ever shows over the keyguard, so it counts as locked whatever the keyguard reports.
    val locked = !preview || context.getSystemService(KeyguardManager::class.java).isKeyguardLocked
    val block = LinkSurfaces.aod(Links.snapshot, settings.links, locked, System.currentTimeMillis())
    linksBox.removeAllViews()
    fun line(s: String, head: Boolean) = linksBox.addView(text(if (head) 14f else 13f, if (head) 0xEEFFFFFF.toInt() else 0x99FFFFFF.toInt()).apply {
      text = s
      gravity = Gravity.CENTER
    })
    block.waiting?.let { line(it, true) }
    block.waitingTitles.forEach { line(it, false) }
    block.briefingHead?.let { line(it, true) }
    block.briefing.forEach { line(it, false) }
    linksBox.visibility = if (block.empty) GONE else VISIBLE
  }

  private fun deriveColours() {
    val gen = ++colourGen
    val src = theme.colours.source
    val c = controller
    runCatching {
      worker.execute {
        val out = when (src) {
          ColorSource.ALBUM_ART -> Colours.albumArt(context, c)
          ColorSource.WALLPAPER -> Colours.wallpaper(context)
          ColorSource.PALETTE -> null
        } ?: palette
        main.post {
          if (gen != colourGen) return@post
          face.apply(theme, out)
          edge.setColors(out)
        }
      }
    }
  }

  private fun loadPhoto() {
    val f = runCatching { Backgrounds.file(context, theme.id) }.getOrNull() ?: return
    runCatching {
      worker.execute {
        val bmp = runCatching { BitmapFactory.decodeFile(f.path) }.getOrNull() ?: return@execute
        main.post {
          if (!isAttachedToWindow) return@post
          if (design != null) return@post face.setPicture(bmp, theme.dim)
          photo.setImageBitmap(bmp)
          photo.visibility = VISIBLE
          dim.visibility = VISIBLE
        }
      }
    }
  }

  private fun text(sp: Float, colour: Int) = TextView(context).apply {
    textSize = sp
    setTextColor(colour)
    typeface = Fonts.get(context)
    maxLines = 1
    ellipsize = TextUtils.TruncateAt.END
  }

  companion object {
    private const val BANDS = 32
    // ':' is not allowed in a package name, so this flash never shares an app's slot.
    private val CHARGE_SWEEP = FlashDecision("halo:charging", DotKind.CHARGING.colour, "sweep", 1, 1_800L)
    private val ART_KEYS = listOf(MediaMetadata.METADATA_KEY_ALBUM_ART, MediaMetadata.METADATA_KEY_ART, MediaMetadata.METADATA_KEY_DISPLAY_ICON)

    fun fullScreen(w: Window) {
      w.attributes = w.attributes.apply { layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS }
      w.insetsController?.let {
        it.hide(WindowInsets.Type.systemBars())
        it.systemBarsBehavior = WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
      }
    }
  }
}
