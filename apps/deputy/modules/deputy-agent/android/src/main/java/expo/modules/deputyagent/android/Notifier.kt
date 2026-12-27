package expo.modules.deputyagent.android

import android.app.KeyguardManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Person
import android.app.RemoteInput
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.drawable.Icon
import android.os.IBinder
import android.view.View
import android.widget.RemoteViews
import expo.modules.deputyagent.R
import expo.modules.deputyagent.core.DeputyNotice
import expo.modules.deputyagent.core.Gate
import expo.modules.deputyagent.core.GateCopy
import expo.modules.deputyagent.core.GateKind
import expo.modules.deputyagent.core.LockScreenNotice

object Notifier {
  private const val APPROVALS = "deputy-approvals"
  private const val RUN = "deputy-run"
  private const val SCHEDULES = "deputy-schedules"
  const val RUN_ID = 1
  private const val GATE_ID = 2
  private const val DONE_ID = 3
  private const val SKIP_ID = 4
  const val REPLY = "reply"
  // shortcut: a system icon until the brand icon is chosen (PRD Q4); then add a monochrome drawable.
  private const val ICON = android.R.drawable.stat_notify_sync

  private fun nm(c: Context) = c.getSystemService(NotificationManager::class.java)

  fun channels(c: Context) = nm(c).createNotificationChannels(
    listOf(
      NotificationChannel(APPROVALS, "Approvals", NotificationManager.IMPORTANCE_HIGH).apply { description = "Deputy asks before steps that can't be undone." },
      NotificationChannel(RUN, "Running task", NotificationManager.IMPORTANCE_LOW).apply { description = "Shows what Deputy is doing, with Stop." },
      NotificationChannel(SCHEDULES, "Repeating tasks", NotificationManager.IMPORTANCE_DEFAULT).apply { description = "Tells you when Deputy skips a repeating task." },
    ),
  )

  // No step text: it names apps, people and messages, and this one can show on the lock screen (LockScreenNotice).
  fun run(c: Context): Notification = Notification.Builder(c, RUN)
    .setSmallIcon(ICON)
    .setContentTitle(LockScreenNotice.RUN_TITLE)
    .setVisibility(LockScreenNotice.visibility(DeputyNotice.RUN))
    .setOngoing(true)
    .setOnlyAlertOnce(true)
    .setContentIntent(openApp(c))
    .addAction(Notification.Action.Builder(null, "Stop", receiver(c, 9, Intent(GateReceiver.STOP), mutable = false)).build())
    .build()

  fun gate(c: Context, g: Gate) {
    val b = Notification.Builder(c, APPROVALS)
      .setSmallIcon(ICON)
      .setCategory(Notification.CATEGORY_REMINDER)
      // Secret: nothing on a secure lock screen, so the owner approves on an unlocked phone and sees what they approve.
      .setVisibility(LockScreenNotice.visibility(DeputyNotice.GATE))
      .setContentIntent(openApp(c))
      .setTimeoutAfter((g.expiresAt - System.currentTimeMillis()).coerceAtLeast(1))
    if (g.kind == GateKind.CONFIRM) {
      val text = GateCopy.notice(g)
      // HyperOS keeps the gate collapsed in the shade and shows actions only when expanded, so the collapsed row has its own buttons.
      val (line, approvable) = GateCopy.row(g)
      val row = RemoteViews(c.packageName, R.layout.deputy_gate).apply {
        setTextViewText(R.id.gate_text, if (approvable || g.details != null) line else "Expand to read and approve: $line")
        if (approvable) setOnClickPendingIntent(R.id.gate_approve, answer(c, 5, g.id, approve = true, row = true)) else setViewVisibility(R.id.gate_approve, View.GONE)
        setOnClickPendingIntent(R.id.gate_deny, answer(c, 6, g.id, approve = false))
      }
      val full = RemoteViews(c.packageName, R.layout.deputy_gate).apply {
        setTextViewText(R.id.gate_text, text)
        setInt(R.id.gate_text, "setMaxLines", 12)
        setViewVisibility(R.id.gate_approve, View.GONE)
        setViewVisibility(R.id.gate_deny, View.GONE)
      }
      // A full-screen intent is meant to keep the heads-up until answered; HyperOS drops it after 1–3 s anyway (StopChip.gate).
      b.setContentTitle("Deputy needs your OK").setContentText(text).setFullScreenIntent(openApp(c), true)
        .setStyle(Notification.DecoratedCustomViewStyle()).setCustomContentView(row).setCustomBigContentView(full).setCustomHeadsUpContentView(full)
      if (g.details == null) b.addAction(Notification.Action.Builder(null, "Approve", answer(c, 0, g.id, approve = true)).setAuthenticationRequired(true).build())
      b.addAction(Notification.Action.Builder(null, "Deny", answer(c, 1, g.id, approve = false)).build())
    } else {
      // HyperOS opened Deputy from a plain Answer action but types inline into WhatsApp's Reply, so this copies a chat message's shape.
      val deputy = Person.Builder().setName("Deputy").build()
      b.setContentTitle("Deputy has a question").setContentText(g.action).setCategory(Notification.CATEGORY_MESSAGE)
        .setStyle(Notification.MessagingStyle(Person.Builder().setName("You").build()).setConversationTitle("Deputy has a question").addMessage(g.action, System.currentTimeMillis(), deputy))
      val input = RemoteInput.Builder(REPLY).setLabel("Your answer").build()
      b.addAction(
        Notification.Action.Builder(Icon.createWithResource(c, ICON), "Answer", answer(c, 2, g.id, approve = false, mutable = true))
          .addRemoteInput(input).setSemanticAction(Notification.Action.SEMANTIC_ACTION_REPLY).setAllowGeneratedReplies(false).build(),
      )
      g.options.take(2).forEachIndexed { i, o -> b.addAction(Notification.Action.Builder(null, o, answer(c, 3 + i, g.id, approve = false, text = o)).build()) }
    }
    nm(c).notify(GATE_ID, b.build())
  }

  fun clearGate(c: Context) = nm(c).cancel(GATE_ID)

  fun finished(c: Context, summary: String) {
    nm(c).cancel(RUN_ID)
    nm(c).notify(
      DONE_ID,
      Notification.Builder(c, RUN).setSmallIcon(ICON).setContentTitle("Deputy finished").setContentText(summary)
        .setVisibility(LockScreenNotice.visibility(DeputyNotice.FINISHED))
        .setStyle(Notification.BigTextStyle().bigText(summary)).setContentIntent(openApp(c)).setAutoCancel(true).build(),
    )
  }

  fun skipped(c: Context, scheduleId: String, name: String, reason: String) = nm(c).notify(
    scheduleId, SKIP_ID,
    Notification.Builder(c, SCHEDULES).setSmallIcon(ICON).setContentTitle("Deputy skipped $name").setContentText(reason)
      .setVisibility(LockScreenNotice.visibility(DeputyNotice.SKIPPED))
      .setStyle(Notification.BigTextStyle().bigText(reason)).setContentIntent(openApp(c)).setAutoCancel(true)
      .addAction(
        Notification.Action.Builder(null, "Run now", receiver(c, 10, Intent(GateReceiver.RUN_SCHEDULE).setIdentifier("run/$scheduleId").putExtra("schedule", scheduleId), mutable = false))
          .setAuthenticationRequired(true).build(),
      )
      .build(),
  )

  fun clearSkipped(c: Context, scheduleId: String) = nm(c).cancel(scheduleId, SKIP_ID)

  private fun answer(c: Context, code: Int, gateId: String, approve: Boolean, text: String? = null, mutable: Boolean = false, row: Boolean = false) = receiver(
    c, code,
    Intent(GateReceiver.ANSWER).setIdentifier("$gateId/$code").putExtra("gate", gateId).putExtra("approve", approve).putExtra("text", text).putExtra("row", row),
    mutable,
  )

  private fun receiver(c: Context, code: Int, intent: Intent, mutable: Boolean): PendingIntent = PendingIntent.getBroadcast(
    c,
    code,
    intent.setClass(c, GateReceiver::class.java),
    PendingIntent.FLAG_UPDATE_CURRENT or if (mutable) PendingIntent.FLAG_MUTABLE else PendingIntent.FLAG_IMMUTABLE,
  )

  private fun openApp(c: Context): PendingIntent? = c.packageManager.getLaunchIntentForPackage(c.packageName)
    ?.let { PendingIntent.getActivity(c, 0, it, PendingIntent.FLAG_IMMUTABLE) }
}

/** Not exported, so only Deputy's notification actions reach it (and apps with notification access, SPEC §8.4); each gate id resolves once. */
class GateReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    when (intent.action) {
      STOP -> {
        AgentRuntime.stop()
        DeputyWidget.refresh(context)   // the widget still says a task runs when the process died in the middle of one
      }
      RUN_SCHEDULE -> intent.getStringExtra("schedule")?.let { Schedules.runNow(context, it) }
      ANSWER -> {
        val gate = intent.getStringExtra("gate") ?: return
        val approve = intent.getBooleanExtra("approve", false)
        // The collapsed row's Approve can't ask for an unlock the way the action's does, so on a locked phone it does nothing.
        if (approve && intent.getBooleanExtra("row", false) && context.getSystemService(KeyguardManager::class.java).isKeyguardLocked) return
        val reply = RemoteInput.getResultsFromIntent(intent)?.getCharSequence(Notifier.REPLY)?.toString()
        AgentRuntime.resolveGate(context, gate, approve, reply ?: intent.getStringExtra("text"))
      }
    }
  }

  companion object {
    const val STOP = "expo.modules.deputyagent.STOP"
    const val ANSWER = "expo.modules.deputyagent.ANSWER"
    const val RUN_SCHEDULE = "expo.modules.deputyagent.RUN_SCHEDULE"
  }
}

class RunService : Service() {
  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    startForeground(Notifier.RUN_ID, Notifier.run(this), ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
    return START_NOT_STICKY
  }
}
