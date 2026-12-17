package expo.modules.notchisland.android

import android.app.ActivityOptions
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.Drawable
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.text.TextUtils
import android.view.Gravity
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import expo.modules.notchisland.core.LinkCard
import expo.modules.notchisland.core.MessagePeek
import expo.modules.notchisland.core.MessageSnapshot
import expo.modules.notchisland.core.PeekWatch
import expo.modules.notchisland.core.PillGeometry

// The app's icon, then the app name, the sender and one line of the message. A tap opens the conversation.
class MessageRow(context: Context, density: Float) : LinearLayout(context) {
  private val icon = ImageView(context).apply { scaleType = ImageView.ScaleType.FIT_CENTER }
  private val app = line(11f, 0x99FFFFFF.toInt())
  private val sender = line(15f, Color.WHITE).apply { setTypeface(typeface, Typeface.BOLD) }
  private val text = line(13f, 0xBFFFFFFF.toInt())
  private var info: MessageInfo? = null
  private var pkg: String? = null
  private var label = ""
  private var appIcon: Drawable? = null
  var onOpened: (() -> Unit)? = null
  /** The phone locked and this message has no public version, so the row emptied itself. */
  var onLocked: (() -> Unit)? = null
  private var shown: MessageSnapshot? = null
  private val main = Handler(Looper.getMainLooper())
  // The lock is read at every bind and every WATCH_MS while bound: a private message swaps to its public version, or empties, as the phone locks.
  private val watcher = object : Runnable {
    override fun run() {
      if (refresh()) main.postDelayed(this, LinkCard.WATCH_MS)
    }
  }

  init {
    orientation = HORIZONTAL
    gravity = Gravity.CENTER_VERTICAL
    val side = (PillGeometry.INSET_SIDE_DP * density).toInt()
    setPadding(side, 0, side, 0)
    val size = (28 * density).toInt()
    addView(icon, LayoutParams(size, size).apply { rightMargin = (12 * density).toInt() })
    val lines = LinearLayout(context).apply { orientation = VERTICAL }
    lines.addView(app)
    lines.addView(sender)
    lines.addView(text)
    addView(lines, LayoutParams(0, LayoutParams.WRAP_CONTENT, 1f))
    setOnClickListener { open() }
  }

  fun bind(m: MessageInfo) {
    info = m
    if (m.snap.pkg != pkg) {
      pkg = m.snap.pkg
      val pm = context.packageManager
      label = runCatching { pm.getApplicationLabel(pm.getApplicationInfo(m.snap.pkg, PackageManager.ApplicationInfoFlags.of(0))).toString() }.getOrDefault("")
      appIcon = runCatching { pm.getApplicationIcon(m.snap.pkg) }.getOrNull()
    }
    icon.setImageDrawable(appIcon)
    app.text = label
    app.visibility = if (label.isEmpty()) GONE else VISIBLE
    shown = null
    main.removeCallbacks(watcher)
    if (refresh()) main.postDelayed(watcher, LinkCard.WATCH_MS)
  }

  fun clear() {
    main.removeCallbacks(watcher)
    info = null
    blank()
  }

  /**
   * Shows the text the lock state allows now. False stops the check: once the peek's 8 s are over (the row is about to go, and a
   * folded card never rebinds it), or with the row emptied and onLocked called when the phone locked and there is no public version.
   */
  private fun refresh(): Boolean {
    val m = info ?: return false
    val locked = LinkRow.lockedNow(context)
    when (MessagePeek.watch(m.snap, locked, System.currentTimeMillis())) {
      PeekWatch.STOP -> {
        if (shown == null) blank()
        return false
      }
      PeekWatch.EMPTY -> {
        blank()
        onLocked?.invoke()
        return false
      }
      PeekWatch.SHOW -> Unit
    }
    val s = MessagePeek.forLock(m.snap, locked) ?: return false
    if (s != shown) {
      shown = s
      sender.text = s.sender
      text.text = s.line
      text.visibility = if (s.line.isEmpty()) GONE else VISIBLE
      contentDescription = listOf(label, s.sender, s.line).filter { it.isNotEmpty() }.joinToString(", ")
    }
    return true
  }

  private fun blank() {
    shown = null
    sender.text = ""
    text.text = ""
    contentDescription = null
  }

  override fun onDetachedFromWindow() {
    main.removeCallbacks(watcher)
    super.onDetachedFromWindow()
  }

  // Android 14+ needs the sender to lend its background-start right; the overlay is a visible window, so it has one.
  private fun open() {
    val m = info ?: return
    val options = if (Build.VERSION.SDK_INT >= 34) {
      @Suppress("DEPRECATION")
      ActivityOptions.makeBasic().setPendingIntentBackgroundActivityStartMode(ActivityOptions.MODE_BACKGROUND_ACTIVITY_START_ALLOWED).toBundle()
    } else null
    val sent = m.tap?.let { runCatching { it.send(context, 0, null, null, null, null, options) }.isSuccess } ?: false
    if (!sent) {
      context.packageManager.getLaunchIntentForPackage(m.snap.pkg)?.let { runCatching { context.startActivity(it.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) } }
    }
    onOpened?.invoke()
  }

  private fun line(size: Float, colour: Int) = TextView(context).apply {
    textSize = size
    setTextColor(colour)
    maxLines = 1
    ellipsize = TextUtils.TruncateAt.END
  }
}
