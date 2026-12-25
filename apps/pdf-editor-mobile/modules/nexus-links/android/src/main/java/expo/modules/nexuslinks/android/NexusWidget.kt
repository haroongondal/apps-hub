package expo.modules.nexuslinks.android

import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri
import expo.modules.homewidget.HomeWidgetProvider
import expo.modules.homewidget.core.WidgetContent
import expo.modules.nexuslinks.core.NexusWidgetContent
import expo.modules.nexuslinks.core.ProvidedRows
import java.io.File
import java.time.ZoneId

/** Nexus's home-screen widget. Its buttons take the launcher shortcuts' way in: ShortcutActivity, which opens a screen and never records or saves. */
class NexusWidget : HomeWidgetProvider() {
  override fun content(context: Context): WidgetContent =
    NexusWidgetContent.build(ProvidedRows.readSmall(File(context.filesDir, NexusWidgetContent.FILE), ProvidedRows.TODAY_FILE_MAX_BYTES), System.currentTimeMillis(), ZoneId.systemDefault())

  override fun tap(context: Context, target: String?): PendingIntent? {
    val intent = if (target == null) context.packageManager.getLaunchIntentForPackage(context.packageName) ?: return null
    else Intent(Intent.ACTION_VIEW, Uri.parse(target)).setClassName(context, SHORTCUT_ACTIVITY).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    return PendingIntent.getActivity(context, 0, intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
  }

  private companion object {
    const val SHORTCUT_ACTIVITY = "expo.modules.audiochunks.android.ShortcutActivity"   // in audio-chunks, which this module does not depend on
  }
}
