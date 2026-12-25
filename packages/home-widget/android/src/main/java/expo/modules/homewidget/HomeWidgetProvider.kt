package expo.modules.homewidget

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context
import android.os.Build
import android.os.Bundle
import android.util.Log
import android.util.SizeF
import android.view.View
import android.widget.RemoteViews
import expo.modules.homewidget.core.WidgetButton
import expo.modules.homewidget.core.WidgetContent
import expo.modules.homewidget.core.WidgetLayout
import expo.modules.homewidget.core.WidgetShape
import java.util.concurrent.Executors

/** A home-screen widget that lays itself out for whatever size the owner gives it. An app says what to show and what a tap opens. */
abstract class HomeWidgetProvider : AppWidgetProvider() {
  /** Read off the main thread, for every redraw. */
  abstract fun content(context: Context): WidgetContent

  /** What a tap on a line or button with this target opens; null is the widget itself. */
  abstract fun tap(context: Context, target: String?): PendingIntent?

  override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) = draw(context, manager, ids)

  override fun onAppWidgetOptionsChanged(context: Context, manager: AppWidgetManager, id: Int, options: Bundle) = draw(context, manager, intArrayOf(id))

  private fun draw(context: Context, manager: AppWidgetManager, ids: IntArray) {
    val app = context.applicationContext
    val pending = goAsync()
    executor.execute {
      try {
        val content = content(app)
        ids.forEach { manager.updateAppWidget(it, views(app, content, manager.getAppWidgetOptions(it))) }
      } catch (e: Exception) {
        Log.w("HomeWidget", "redraw failed: ${e.javaClass.simpleName}")
      } finally {
        pending?.finish()
      }
    }
  }

  private fun views(c: Context, content: WidgetContent, options: Bundle): RemoteViews {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      @Suppress("DEPRECATION")
      val sizes = options.getParcelableArrayList<SizeF>(AppWidgetManager.OPTION_APPWIDGET_SIZES).orEmpty().filter { it.width > 0 && it.height > 0 }.distinct().take(MAX_SIZES)
      if (sizes.isNotEmpty()) return RemoteViews(sizes.associateWith { view(c, content, it.width, it.height) })
    }
    // Upright the widget is as narrow and as tall as it gets; on its side the reverse. A launcher that reports nothing gets the size it is first placed at.
    fun dp(key: String, otherwise: Float) = options.getInt(key).takeIf { it > 0 }?.toFloat() ?: otherwise
    val portrait = view(c, content, dp(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, FIRST_WIDTH), dp(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, FIRST_HEIGHT))
    val landscape = view(c, content, dp(AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH, FIRST_WIDTH), dp(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, FIRST_HEIGHT))
    return RemoteViews(landscape, portrait)
  }

  private fun view(c: Context, content: WidgetContent, width: Float, height: Float): RemoteViews {
    val plan = WidgetLayout.plan(width, height, content.lines.size.takeIf { it > 0 } ?: EMPTY_LINES, content.buttons.size, c.resources.configuration.fontScale)
    val root = RemoteViews(
      c.packageName,
      when (plan.shape) {
        WidgetShape.COLUMN -> R.layout.home_widget_column
        WidgetShape.BUTTONS -> R.layout.home_widget_row_buttons
        WidgetShape.ROW -> R.layout.home_widget_row
        WidgetShape.CARD -> R.layout.home_widget_card
      },
    )
    tap(c, null)?.let { root.setOnClickPendingIntent(R.id.home_widget_root, it) }
    if (plan.shape == WidgetShape.ROW) {
      val line = content.lines.firstOrNull()
      root.setTextViewText(R.id.home_widget_title, line?.text ?: content.title)
      root.setTextViewText(R.id.home_widget_detail, line?.detail?.ifEmpty { content.title } ?: content.empty)
    }
    if (plan.shape == WidgetShape.CARD) {
      root.setTextViewText(R.id.home_widget_title, content.title)
      root.removeAllViews(R.id.home_widget_lines)
      if (content.lines.isEmpty()) root.addView(R.id.home_widget_lines, RemoteViews(c.packageName, R.layout.home_widget_empty).apply {
        setTextViewText(R.id.home_widget_text, content.empty)
        setInt(R.id.home_widget_text, "setMaxLines", plan.lines)
      })
      content.lines.take(plan.lines).forEach { l ->
        root.addView(R.id.home_widget_lines, RemoteViews(c.packageName, R.layout.home_widget_line).apply {
          val narrow = width < WidgetLayout.NARROW
          setTextViewText(R.id.home_widget_text, if (narrow) l.short ?: l.text else l.text)
          setTextViewText(R.id.home_widget_detail, if (narrow && l.short == null) "" else l.detail)
          l.target?.let { t -> tap(c, t) }?.let { setOnClickPendingIntent(R.id.home_widget_line, it) }
        })
      }
    }
    val slot = when (plan.shape) {
      WidgetShape.COLUMN -> R.layout.home_widget_slot_tall
      WidgetShape.ROW -> R.layout.home_widget_slot
      WidgetShape.BUTTONS, WidgetShape.CARD -> R.layout.home_widget_slot_wide
    }
    root.removeAllViews(R.id.home_widget_buttons)
    content.buttons.take(plan.buttons).forEachIndexed { i, b -> root.addView(R.id.home_widget_buttons, button(c, b, main = i == 0, slot = slot, label = plan.labels)) }
    return root
  }

  private fun button(c: Context, b: WidgetButton, main: Boolean, slot: Int, label: Boolean): RemoteViews {
    val face = RemoteViews(c.packageName, if (main) R.layout.home_widget_button_main else R.layout.home_widget_button).apply {
      setImageViewResource(R.id.home_widget_icon, b.icon)
      if (label) {
        setTextViewText(R.id.home_widget_label, b.label)
        setViewVisibility(R.id.home_widget_label, View.VISIBLE)
      }
      setContentDescription(R.id.home_widget_button, b.label)
      tap(c, b.target)?.let { setOnClickPendingIntent(R.id.home_widget_button, it) }
    }
    return RemoteViews(c.packageName, slot).apply { addView(R.id.home_widget_slot, face) }
  }

  private companion object {
    const val EMPTY_LINES = 2         // the "nothing here" text may wrap once when there is room
    const val MAX_SIZES = 16          // RemoteViews takes no more
    const val FIRST_WIDTH = 250f
    const val FIRST_HEIGHT = 170f
    val executor = Executors.newSingleThreadExecutor { r -> Thread(r, "home-widget").apply { isDaemon = true } }
  }
}
