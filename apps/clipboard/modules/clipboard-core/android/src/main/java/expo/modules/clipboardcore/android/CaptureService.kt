package expo.modules.clipboardcore.android

import android.accessibilityservice.AccessibilityService
import android.content.ClipboardManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.PixelFormat
import android.graphics.Rect
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.provider.Settings
import android.view.Gravity
import android.view.View
import android.view.WindowManager
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityWindowInfo
import expo.modules.clipboardcore.core.CopySignal
import expo.modules.clipboardcore.core.FocusRead

private const val TRIGGER_DELAY_MS = 150L
private val RETRY_MS = listOf(300L, 600L, 1000L)
private const val GIVE_UP_MS = 1500L
/** How long a tap on the bubble may wait for the clipboard before its list opens; the reads measured on the phone took 105 to 247 ms. */
private const val OPEN_GIVE_UP_MS = 600L

class CaptureService : AccessibilityService() {
  private val main = Handler(Looper.getMainLooper())
  private var grabbing = false
  private var foreground: String? = null

  override fun onServiceConnected() {
    connected = true
    runCatching { ClipStore.get(this).heartbeat() }
    // No event comes for an app that is already in front.
    runCatching { ClipStore.get(this).noteWindow(null, activeApp()) }
  }

  override fun onUnbind(intent: Intent?): Boolean {
    connected = false
    runCatching { ClipStore.get(this).endSpell() }
    Bubble.hide()
    return super.onUnbind(intent)
  }

  override fun onInterrupt() = Unit

  override fun onAccessibilityEvent(e: AccessibilityEvent) {
    if (e.eventType == AccessibilityEvent.TYPE_WINDOWS_CHANGED || e.eventType == AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED) {
      val keyboard = runCatching { windows }.getOrNull()?.firstOrNull { it.type == AccessibilityWindowInfo.TYPE_INPUT_METHOD }
      Bubble.update(this, keyboard?.let { Rect().also(it::getBoundsInScreen).top })
      val sender = if (e.eventType == AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED) e.packageName?.toString() else null
      runCatching { ClipStore.get(this).noteWindow(sender, activeApp()) }
      if (e.eventType == AccessibilityEvent.TYPE_WINDOWS_CHANGED) return
    }
    val pkg = e.packageName?.toString()
    val text = "${e.text} ${e.contentDescription ?: ""}"
    val type = AccessibilityEvent.eventTypeToString(e.eventType)
    if (e.eventType == AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED && pkg != null && pkg != packageName && pkg !in CopySignal.SYSTEM) {
      foreground = pkg
    }
    val copy = CopySignal.isCopy(e.eventType, pkg, text, packageName)
    // Paused, or from a never-save app: no grab at all, so the clipboard is not read.
    if (copy) ClipStore.get(this).noteCopy(CopySignal.source(e.eventType, pkg, foreground))
    if (copy && !grabbing && ClipStore.get(this).mayCapture(CopySignal.source(e.eventType, pkg, foreground))) {
      val source = CopySignal.source(e.eventType, pkg, foreground)
      main.postDelayed({ grab(type, source) }, TRIGGER_DELAY_MS)
    }
  }

  /** The app whose own window is in front, or null when it cannot be read. Only the package name is taken from the window. */
  private fun activeApp(): String? = runCatching {
    windows.firstOrNull { it.type == AccessibilityWindowInfo.TYPE_APPLICATION && it.isActive }?.root?.packageName?.toString()
  }.getOrNull()

  private fun grab(via: String, source: String?) {
    if (grabbing || !ClipStore.get(this).mayCapture(source)) return
    val cm = getSystemService(ClipboardManager::class.java)
    val t0 = SystemClock.uptimeMillis()
    withFocus(GIVE_UP_MS, 0, {
      // A pause started or an app was listed since the copy was seen: read nothing.
      if (ClipStore.get(this).mayCapture(source)) {
        ClipStore.get(this).read(cm, source, via, SystemClock.uptimeMillis() - t0)
      } else {
        ClipStore.get(this).noteRefused()
        false
      }
    })
  }

  /**
   * A tap on the bubble: saves the copy no event announced (an app's own Copy button), then runs [then], which opens the list. When the
   * clipboard cannot be read in time the list opens without that copy, and the next tap tries again.
   */
  fun readOnOpen(then: () -> Unit) {
    // Paused: nothing may be saved, so the field keeps its focus.
    if (!ClipStore.get(this).mayCapture(null)) return then()
    // An announced copy is being saved right now: wait for it. A grab always ends by GIVE_UP_MS.
    if (grabbing) {
      main.postDelayed({ readOnOpen(then) }, TRIGGER_DELAY_MS)
      return
    }
    val cm = getSystemService(ClipboardManager::class.java)
    // This flag leaves the keyboard with the field: the bubble and its list close when the keyboard does.
    withFocus(OPEN_GIVE_UP_MS, WindowManager.LayoutParams.FLAG_ALT_FOCUSABLE_IM, { ClipStore.get(this).captureOnOpen(cm) }, then)
  }

  /** Runs [read] while a 1 px window of ours has focus, until it answers or [giveUp] ms are over, then takes the window away and runs [then]. */
  private fun withFocus(giveUp: Long, flags: Int, read: () -> Boolean?, then: () -> Unit = {}) {
    val wm = getSystemService(WindowManager::class.java)
    val view = View(this)
    val focus = FocusRead(read, {
      runCatching { wm.removeView(view) }
      grabbing = false
    }) { saved ->
      if (saved == true) ClipStore.onAdded?.invoke()
      then()
    }
    // Only the focused app may read the clipboard, and the focus callback sometimes never arrives even though the read works, so timers retry too.
    view.viewTreeObserver.addOnWindowFocusChangeListener { has -> if (has) focus.run(last = false) }
    val lp = WindowManager.LayoutParams(
      1, 1,
      WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,
      flags or WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL or WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE,
      PixelFormat.TRANSPARENT,
    ).apply { gravity = Gravity.TOP or Gravity.START }
    if (runCatching { wm.addView(view, lp) }.isFailure) return then()
    grabbing = true
    RETRY_MS.filter { it < giveUp }.forEach { main.postDelayed({ focus.run(last = false) }, it) }
    main.postDelayed({ focus.run(last = true) }, giveUp)
  }

  companion object {
    @Volatile var connected = false
      private set

    fun isEnabled(context: Context): Boolean {
      val ours = ComponentName(context, CaptureService::class.java)
      return Settings.Secure.getString(context.contentResolver, Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES)
        ?.split(':')?.any { ComponentName.unflattenFromString(it) == ours } == true
    }
  }
}
