package expo.modules.strongroomvault.android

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
import android.content.Intent
import android.content.SharedPreferences
import android.os.SystemClock
import expo.modules.strongroomvault.core.FixReminder
import expo.modules.strongroomvault.core.ReminderTap
import java.time.Duration
import java.time.Instant
import java.time.ZonedDateTime

/** The daily reminder of "Fix 5 today" (DESIGN §16). It runs while the vault is locked, so it never opens it, and says the same whatever is in it. */
internal object FixReminders {
  private const val JOB_ID = 7403
  private const val NOTE_ID = 2
  private const val CHANNEL = "fixReminder"

  val tap = ReminderTap(SystemClock::elapsedRealtime)

  fun enabled(context: Context) = store(context).load() != null

  /** The screen's word for it (Status.fixReminder). */
  fun state(context: Context): String {
    if (!enabled(context)) return "off"
    val notes = context.getSystemService(NotificationManager::class.java)
    val muted = notes.getNotificationChannel(CHANNEL)?.importance == NotificationManager.IMPORTANCE_NONE
    return if (notes.areNotificationsEnabled() && !muted) "on" else "blocked"
  }

  @Synchronized fun set(context: Context, on: Boolean) = reminder(context).set(on)

  @Synchronized fun opened(context: Context) = reminder(context).opened()

  // Reads the vault under this lock, so an older answer can't be written over a newer one.
  @Synchronized fun refresh(context: Context, nothingLeft: () -> Boolean) = reminder(context).refresh(nothingLeft)

  @Synchronized fun check(context: Context) = reminder(context).check()

  private fun reminder(context: Context) = DailyReminder(store(context), object : ReminderPhone {
    private val jobs = context.getSystemService(JobScheduler::class.java)
    private val notes = context.getSystemService(NotificationManager::class.java)

    override fun show() = show(context)

    override fun clear() = notes.cancel(NOTE_ID)

    // Not persisted, as SyncJobService: that needs a permission to run at boot. A restart drops it until Strongroom next runs.
    override fun wake(after: Duration) {
      jobs.schedule(JobInfo.Builder(JOB_ID, ComponentName(context, FixReminderJob::class.java)).setMinimumLatency(after.toMillis()).build())
    }

    override fun sleep() = jobs.cancel(JOB_ID)
  }, ZonedDateTime::now)

  private fun show(context: Context) {
    val notes = context.getSystemService(NotificationManager::class.java)
    notes.createNotificationChannel(NotificationChannel(CHANNEL, "Daily password reminder", NotificationManager.IMPORTANCE_DEFAULT))
    val note = Notification.Builder(context, CHANNEL)
      .setSmallIcon(android.R.drawable.ic_lock_idle_lock)
      .setContentTitle("Your five passwords for today are ready.")
      .setCategory(Notification.CATEGORY_REMINDER)
      .setContentIntent(PendingIntent.getActivity(context, 0, Intent(context, OpenFixesActivity::class.java), PendingIntent.FLAG_IMMUTABLE))
      .setAutoCancel(true)
      .setLocalOnly(true)
      .build()
    notes.notify(NOTE_ID, note)
  }

  private fun store(context: Context) = FixReminderPrefs(VaultHolder.prefs(context))
}

/** What the reminder asks of the phone. */
internal interface ReminderPhone {
  fun show()

  /** Takes the notification away. */
  fun clear()

  /** One job, replacing the one before. */
  fun wake(after: Duration)

  /** Drops the job. */
  fun sleep()
}

internal class DailyReminder(private val prefs: FixReminderPrefs, private val phone: ReminderPhone, private val clock: () -> ZonedDateTime) {
  // Switched on from the list itself, so that is when it was last opened.
  fun set(on: Boolean) {
    prefs.save(if (on) FixReminder.opened(clock()) else null)
    check()
  }

  fun opened() {
    val r = prefs.load() ?: return
    prefs.save(FixReminder.opened(clock()).copy(nothingLeft = r.nothingLeft))
    phone.clear()
    check()
  }

  fun refresh(nothingLeft: () -> Boolean) {
    val r = prefs.load() ?: return
    prefs.save(r.found(nothingLeft(), clock()))
    check()
  }

  /** Reminds if it is time and sets the job for the next time, or drops both. */
  fun check() {
    val now = clock()
    val c = prefs.load()?.check(now)
    if (c != null) prefs.save(c.after) // before it shows: a killed app must not remind twice
    if (c?.remind == true) phone.show()
    val next = c?.next
    if (next == null) {
      phone.sleep()
      phone.clear()
    } else {
      phone.wake(Duration.between(now, next))
    }
  }
}

/** Nothing here names a login or counts them: these settings can be read while the vault is locked. No settings at all is off. */
internal class FixReminderPrefs(private val p: SharedPreferences) {
  fun load(): FixReminder? =
    if (p.contains(MINUTE)) FixReminder(p.getInt(MINUTE, 0), Instant.ofEpochMilli(p.getLong(LAST, 0)), p.getBoolean(NOTHING_LEFT, false)) else null

  fun save(r: FixReminder?) {
    val e = p.edit()
    if (r == null) e.remove(MINUTE).remove(LAST).remove(NOTHING_LEFT)
    else e.putInt(MINUTE, r.minute).putLong(LAST, r.last.toEpochMilli()).putBoolean(NOTHING_LEFT, r.nothingLeft)
    e.commit()
  }

  private companion object {
    const val MINUTE = "fixReminderMinute"
    const val LAST = "fixReminderLast"
    const val NOTHING_LEFT = "fixReminderNothingLeft"
  }
}

class FixReminderJob : JobService() {
  override fun onStartJob(params: JobParameters): Boolean {
    FixReminders.check(this)
    return false
  }

  override fun onStopJob(params: JobParameters) = false
}
