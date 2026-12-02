package expo.modules.notchisland.android

import android.app.KeyguardManager
import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Typeface
import android.os.PowerManager
import android.text.TextUtils
import android.view.Gravity
import android.widget.LinearLayout
import android.widget.TextView
import expo.modules.notchisland.core.LinkCard
import expo.modules.notchisland.core.LinkCardRow
import expo.modules.notchisland.core.PillGeometry

/**
 * I9: Halo's waiting and briefing lines in the open card, only while the phone is unlocked and lit. The lock is read again at
 * every bind and every draw; a draw that finds the phone locked draws nothing and drops the text. Read-only: no tap action.
 */
class LinkRow(context: Context, density: Float) : LinearLayout(context) {
  private val head = line(13f, Color.WHITE).apply { setTypeface(typeface, Typeface.BOLD) }
  private val lines = List(LinkCard.MAX_LINES) { line(13f, 0xBFFFFFFF.toInt()) }
  private var row: LinkCardRow? = null
  var onGateClosed: (() -> Unit)? = null

  init {
    orientation = VERTICAL
    gravity = Gravity.CENTER_VERTICAL
    val side = (PillGeometry.INSET_SIDE_DP * density).toInt()
    setPadding(side, 0, side, 0)
    addView(head)
    lines.forEach(::addView)
    importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_YES
  }

  fun bind(r: LinkCardRow) {
    row = r
    head.text = r.head
    lines.forEachIndexed { i, v ->
      v.text = r.lines.getOrNull(i).orEmpty()
      v.visibility = if (i < r.lines.size) VISIBLE else GONE
    }
    contentDescription = (listOf(r.head) + r.lines).joinToString(", ")
  }

  fun clear() {
    row = null
    head.text = ""
    lines.forEach { it.text = "" }
    contentDescription = null
  }

  override fun dispatchDraw(canvas: Canvas) {
    if (LinkCard.shown(lockedNow(context), screenOnNow(context), row) == null) {
      if (row != null) post {
        clear()
        onGateClosed?.invoke()
      }
      return
    }
    super.dispatchDraw(canvas)
  }

  private fun line(size: Float, colour: Int) = TextView(context).apply {
    textSize = size
    setTextColor(colour)
    maxLines = 1
    ellipsize = TextUtils.TruncateAt.END
  }

  companion object {
    /** null when it cannot be read, which the gate treats as locked. */
    fun lockedNow(c: Context): Boolean? = runCatching { c.getSystemService(KeyguardManager::class.java)?.isKeyguardLocked }.getOrNull()

    fun screenOnNow(c: Context): Boolean? = runCatching { c.getSystemService(PowerManager::class.java)?.isInteractive }.getOrNull()
  }
}
