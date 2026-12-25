package expo.modules.inflowcore.android

import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import expo.modules.homewidget.HomeWidgetProvider
import expo.modules.homewidget.HomeWidgets
import expo.modules.homewidget.core.WidgetContent
import expo.modules.inflowcore.core.InflowWidgetContent
import java.time.ZoneId

/** Inflow's home-screen widget. Every tap opens Inflow, where the fingerprint comes first; nothing is changed from the home screen. */
class InflowWidget : HomeWidgetProvider() {
  override fun content(context: Context): WidgetContent {
    val store = StoreHolder.get(context).getOrNull() ?: return InflowWidgetContent.UNREADABLE
    val now = System.currentTimeMillis()
    val zone = ZoneId.systemDefault()
    val waiting = SqlSuggestionStore(store.db).waiting().count { it.expiresAt > now }
    return InflowWidgetContent.build(StoreBriefingInputs(store, context, zone), waiting, InflowWidgetContent.showsPrivate(store.meta(InflowWidgetContent.META)), now, zone)
  }

  // The identifier says which place, and keeps each button's PendingIntent its own.
  override fun tap(context: Context, target: String?): PendingIntent? =
    PendingIntent.getActivity(context, 0, Intent(context, WidgetOpenActivity::class.java).setIdentifier(target), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)

  companion object {
    fun refresh(context: Context) = HomeWidgets.refresh(context, InflowWidget::class.java)
  }
}
