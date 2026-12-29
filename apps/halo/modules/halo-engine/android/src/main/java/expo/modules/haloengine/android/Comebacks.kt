package expo.modules.haloengine.android

import android.app.ActivityManager
import android.app.ApplicationExitInfo
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.ComponentName
import android.content.Context
import android.graphics.drawable.Icon
import expo.modules.haloengine.core.Comeback
import expo.modules.haloengine.core.ComebackStep
import expo.modules.haloengine.core.ProcessEnd
import expo.modules.haloengine.core.RunState
import expo.modules.notchisland.android.NotchWatch
import java.time.Instant

/** Brings Halo back after Android closed it, or says once that it stopped. The decision is in core/Comeback.kt. */
object Comebacks {
  private const val FILE = "halo_run"
  private const val CHANNEL = "halo_stopped"
  private const val NOTICE_ID = 7002
  private const val JOB_ID = 7003
  private const val CHECK_MS = 15 * 60_000L

  private fun prefs(ctx: Context) = ctx.applicationContext.getSharedPreferences(FILE, Context.MODE_PRIVATE)

  private fun load(ctx: Context): RunState = prefs(ctx).run {
    // The first run of a version that keeps this: older ends say nothing about what the person wants now.
    if (!contains("personOnAt")) edit().putLong("personOnAt", System.currentTimeMillis()).commit()
    RunState(
      stopped = getBoolean("stopped", false),
      startedAt = getLong("startedAt", 0L),
      tries = getString("tries", "").orEmpty().split(',').mapNotNull { it.toLongOrNull() },
      told = getBoolean("told", false),
      personOnAt = getLong("personOnAt", 0L),
      closed = getBoolean("closed", false),
    )
  }

  // commit, not apply: a Halo that dies right after its start must still find that try, or the limit never counts it.
  private fun save(ctx: Context, s: RunState) {
    prefs(ctx).edit().putBoolean("stopped", s.stopped).putLong("startedAt", s.startedAt)
      .putString("tries", s.tries.joinToString(",")).putBoolean("told", s.told)
      .putLong("personOnAt", s.personOnAt).putBoolean("closed", s.closed).commit()
  }

  fun stopped(ctx: Context): Boolean = load(ctx).stopped

  /** Stop was pressed: nothing but the person starts Halo again, in this process or a later one. */
  fun stop(ctx: Context) = save(ctx, load(ctx).copy(stopped = true))

  /** The person started Halo or switched something on: Stop ends and the count starts over. */
  fun byPerson(ctx: Context) = save(ctx, Comeback.byPerson(load(ctx), System.currentTimeMillis()))

  /** Start paths of the person: a button, a tile, or opening the app. */
  fun startByPerson(ctx: Context, path: String) {
    byPerson(ctx)
    HaloService.start(ctx, HaloService.MEDIA_PLAYBACK, path)
  }

  /** The service is in the foreground. */
  fun ran(ctx: Context) {
    val s = load(ctx).copy(startedAt = System.currentTimeMillis(), told = false)
    save(ctx, s)
    ctx.getSystemService(NotificationManager::class.java).cancel(NOTICE_ID)
    lookAtNotch(ctx, "service")
    // A preview can run a stopped Halo; that must not leave a check behind.
    if (!s.stopped && SettingsStore.serviceWanted(ctx)) scheduleCheck(ctx)
  }

  /** Start paths without the person: the phone started, an app update, the notification listener and the check. */
  fun comeBack(ctx: Context, path: String): ComebackStep {
    if (HaloService.running) return ComebackStep.WAIT
    return decide(ctx, path).also { if (it == ComebackStep.START) HaloService.start(ctx, HaloService.SPECIAL_USE, path) }
  }

  /** Android is re-creating the service itself; false means it should not run. */
  fun mayRestart(ctx: Context): Boolean = decide(ctx, "restart").let { it == ComebackStep.START || it == ComebackStep.WAIT }

  private fun decide(ctx: Context, path: String): ComebackStep {
    val (step, state) = Comeback.decide(SettingsStore.serviceWanted(ctx), ends(ctx), load(ctx), System.currentTimeMillis())
    ProbeLog.log(ctx, "comeback", "path=$path ${step.name.lowercase()} tries=${state.tries.size} closed=${state.closed}")
    save(ctx, state)
    if (step == ComebackStep.TELL) tell(ctx)
    return step
  }

  private fun exits(ctx: Context) = ctx.getSystemService(ActivityManager::class.java).getHistoricalProcessExitReasons(null, 0, 0)

  // "User requested" is Stop in "Active apps", Force stop and the phone's clean-up at lock. On Android 13 an app update has the same reason, so there it costs one tap.
  private fun ends(ctx: Context): List<ProcessEnd> =
    exits(ctx).map { ProcessEnd(it.timestamp, Comeback.closeWasByPerson(it.reason == ApplicationExitInfo.REASON_USER_REQUESTED, it.description)) }

  /** Looks whether the Notch's switch went off. The log line carries Halo's newest end, the one clue to what else happened. */
  fun lookAtNotch(ctx: Context, path: String) {
    NotchWatch.log = { app, line ->
      val e = exits(app).firstOrNull()
      ProbeLog.log(app, "notch", "$line, last end=${e?.let { "reason ${it.reason} ${Comeback.cleanUp(it.description) ?: ""} ${Instant.ofEpochMilli(it.timestamp)}" } ?: "none"}")
    }
    NotchWatch.look(ctx, path)
  }

  /** One quiet notification per stop, with one button. */
  fun tell(ctx: Context) {
    val s = load(ctx)
    if (s.told || s.stopped || !SettingsStore.serviceWanted(ctx)) return
    save(ctx, s.copy(told = true))
    val nm = ctx.getSystemService(NotificationManager::class.java)
    nm.createNotificationChannel(NotificationChannel(CHANNEL, "When Halo stops", NotificationManager.IMPORTANCE_LOW))
    val icon = Icon.createWithResource(ctx, ctx.applicationInfo.icon)
    val turnOn = PendingIntent.getForegroundService(ctx, 0, HaloService.turnOnIntent(ctx), PendingIntent.FLAG_IMMUTABLE)
    val open = ctx.packageManager.getLaunchIntentForPackage(ctx.packageName)?.let { PendingIntent.getActivity(ctx, 0, it, PendingIntent.FLAG_IMMUTABLE) }
    nm.notify(
      NOTICE_ID,
      Notification.Builder(ctx, CHANNEL)
        .setSmallIcon(icon)
        .setContentTitle("Halo has stopped")
        .setContentText("The edge lights, always-on screen and battery alarms stay off until you turn it on.")
        .setContentIntent(open)
        .setAutoCancel(true)
        .addAction(Notification.Action.Builder(icon, "Turn on", turnOn).build())
        .build(),
    )
  }

  // Android's own restart and the listener are both skipped on some phones; without this nothing would notice that Halo is off.
  private fun scheduleCheck(ctx: Context) {
    val jobs = ctx.getSystemService(JobScheduler::class.java)
    if (jobs.getPendingJob(JOB_ID) != null) return
    jobs.schedule(JobInfo.Builder(JOB_ID, ComponentName(ctx, ComebackJob::class.java)).setPeriodic(CHECK_MS).setPersisted(true).build())
  }

  fun cancelCheck(ctx: Context) = ctx.getSystemService(JobScheduler::class.java).cancel(JOB_ID)
}

/** Every 15 minutes: is Halo still running? The next run of the service schedules it again after it cancelled itself. */
class ComebackJob : JobService() {
  override fun onStartJob(params: JobParameters): Boolean {
    Comebacks.lookAtNotch(this, "check")
    if (HaloService.running) return false
    val step = Comebacks.comeBack(this, "check")
    if (step == ComebackStep.OFF || step == ComebackStep.TELL) Comebacks.cancelCheck(this)
    return false
  }

  override fun onStopJob(params: JobParameters) = false
}
