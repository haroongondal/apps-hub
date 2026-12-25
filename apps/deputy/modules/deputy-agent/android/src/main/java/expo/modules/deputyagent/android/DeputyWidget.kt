package expo.modules.deputyagent.android

import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.provider.Settings
import expo.modules.deputyagent.core.DeputyWidgetContent
import expo.modules.deputyagent.core.QuickOpen
import expo.modules.deputyagent.core.ServiceSetting
import expo.modules.homewidget.HomeWidgetProvider
import expo.modules.homewidget.HomeWidgets
import expo.modules.homewidget.core.WidgetContent
import java.time.ZoneId

/** Deputy's home-screen widget. Like the tile and the pinned shortcuts, it opens drafts and screens and never starts a run or answers a gate. */
class DeputyWidget : HomeWidgetProvider() {
  override fun content(context: Context): WidgetContent {
    val enabled = Settings.Secure.getString(context.contentResolver, Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES)
    return DeputyWidgetContent.build(
      serviceOn = ServiceSetting.isEnabled(enabled, context.packageName, DeputyAccessibilityService::class.java.name),
      running = AgentRuntime.active,
      needsOk = AgentRuntime.pendingGate() != null,
      schedules = Schedules.list(context),
      tasks = OwnerStore.tasks(context),
      drafts = OwnerStore.drafts(context),
      now = System.currentTimeMillis(),
      zone = ZoneId.systemDefault(),
    )
  }

  override fun tap(context: Context, target: String?): PendingIntent? {
    val flags = PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
    if (target == DeputyWidgetContent.STOP) return PendingIntent.getBroadcast(context, 0, Intent(context, GateReceiver::class.java).setAction(GateReceiver.STOP), flags)
    if (target == null) return context.packageManager.getLaunchIntentForPackage(context.packageName)?.let { PendingIntent.getActivity(context, 0, it, flags) }
    val task = DeputyWidgetContent.taskId(target)
    val intent = Intent(context, QuickDraftActivity::class.java).setAction(if (task == null) target else QuickOpen.ACTION_OPEN_TASK)
    // The identifier keeps each saved task's intent its own; extras alone don't tell PendingIntents apart.
    if (task != null) intent.setIdentifier(task).putExtra(QuickOpen.EXTRA_TASK_ID, task)
    return PendingIntent.getActivity(context, 0, intent, flags)
  }

  companion object {
    fun refresh(context: Context) = HomeWidgets.refresh(context, DeputyWidget::class.java)
  }
}
