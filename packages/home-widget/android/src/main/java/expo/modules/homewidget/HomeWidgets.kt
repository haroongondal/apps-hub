package expo.modules.homewidget

import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.Handler
import android.os.Looper
import java.util.Collections

object HomeWidgets {
  // Long enough for a burst of changes to become one redraw, and for the change behind this call to be saved.
  private const val SETTLE_MS = 1_000L
  private val main = Handler(Looper.getMainLooper())
  private val waiting = Collections.synchronizedSet(HashSet<Class<*>>())

  /** What the widget shows changed: redraws every copy on the home screen, at most once a second. Any thread; does nothing when none is placed. */
  fun refresh(context: Context, provider: Class<out HomeWidgetProvider>) {
    if (!waiting.add(provider)) return
    val app = context.applicationContext
    main.postDelayed({
      waiting.remove(provider)
      runCatching {
        val ids = AppWidgetManager.getInstance(app)?.getAppWidgetIds(ComponentName(app, provider)) ?: IntArray(0)
        if (ids.isNotEmpty()) app.sendBroadcast(Intent(app, provider).setAction(AppWidgetManager.ACTION_APPWIDGET_UPDATE).putExtra(AppWidgetManager.EXTRA_APPWIDGET_IDS, ids))
      }
    }, SETTLE_MS)
  }
}
