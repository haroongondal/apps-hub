package expo.modules.deputyagent.android

import android.Manifest
import android.app.Activity
import android.content.ContentUris
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Bundle
import android.provider.CalendarContract
import android.provider.CalendarContract.Attendees
import android.provider.CalendarContract.Calendars
import android.provider.CalendarContract.Events
import android.provider.CalendarContract.Instances
import expo.modules.deputyagent.core.Busy
import expo.modules.deputyagent.core.CalendarBook
import expo.modules.deputyagent.core.CalendarRef
import expo.modules.deputyagent.core.EventPlan
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.withTimeoutOrNull

/** `core/CalendarBook` over Android's calendar store, which every calendar app on the phone shows. It only ever inserts. */
class PhoneCalendar(private val context: Context) : CalendarBook {
  override fun apps(): List<String> = listOf(Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_APP_CALENDAR), Intent(Intent.ACTION_INSERT, Events.CONTENT_URI))
    .flatMap { context.packageManager.queryIntentActivities(it, 0) }.map { it.activityInfo.packageName }.filter { it != "android" }.distinct()

  override suspend fun writable(): List<CalendarRef>? {
    if (!allowed(context)) CalendarAccessActivity.ask(context)
    if (!allowed(context)) return null
    return context.contentResolver.query(
      Calendars.CONTENT_URI, arrayOf(Calendars._ID, Calendars.CALENDAR_DISPLAY_NAME, Calendars.IS_PRIMARY, Calendars.ACCOUNT_TYPE, Calendars.ACCOUNT_NAME, Calendars.OWNER_ACCOUNT, Calendars.CALENDAR_ACCESS_LEVEL),
      "${Calendars.CALENDAR_ACCESS_LEVEL} >= ${Calendars.CAL_ACCESS_CONTRIBUTOR} AND ${Calendars.VISIBLE} = 1", null, null,
    )?.use { c ->
      buildList {
        while (c.moveToNext()) {
          val local = c.getString(3) == CalendarContract.ACCOUNT_TYPE_LOCAL
          val account = c.getString(4).orEmpty()
          val shared = !local && CalendarRef.shared(account, c.getString(5).orEmpty(), c.getInt(6) >= Calendars.CAL_ACCESS_OWNER)
          add(CalendarRef(c.getLong(0), c.getString(1).orEmpty(), c.getInt(2) == 1, local, account, shared))
        }
      }
    }.orEmpty()
  }

  override fun during(begin: Long, end: Long): List<Busy> {
    val uri = Instances.CONTENT_URI.buildUpon().also { ContentUris.appendId(it, begin); ContentUris.appendId(it, end) }.build()
    return context.contentResolver.query(
      uri, arrayOf(Instances.TITLE, Instances.BEGIN, Instances.END),
      "${Instances.ALL_DAY} = 0 AND ${Instances.VISIBLE} = 1 AND ${Instances.SELF_ATTENDEE_STATUS} != ${Attendees.ATTENDEE_STATUS_DECLINED}", null, Instances.BEGIN,
    )?.use { c -> buildList { while (size < 50 && c.moveToNext()) add(Busy(c.getString(0).orEmpty(), c.getLong(1), c.getLong(2))) } }.orEmpty()
  }

  override fun add(event: EventPlan, calendar: CalendarRef): Boolean {
    val values = ContentValues().apply {
      put(Events.CALENDAR_ID, calendar.id)
      put(Events.TITLE, event.title)
      put(Events.DTSTART, event.begin)
      put(Events.DTEND, event.end)
      put(Events.ALL_DAY, if (event.allDay) 1 else 0)
      put(Events.EVENT_TIMEZONE, if (event.allDay) "UTC" else event.zone.id)
    }
    val uri = context.contentResolver.insert(Events.CONTENT_URI, values) ?: return false
    // Read back, so "added" is said only about an event that is there.
    return context.contentResolver.query(uri, arrayOf(Events.TITLE, Events.DTSTART), null, null, null)
      ?.use { it.moveToFirst() && it.getString(0) == event.title && it.getLong(1) == event.begin } == true
  }

  companion object {
    /** One Android prompt covers both. Reading is needed too: an event goes into a calendar by its id, and a clash is shown before the yes. */
    val PERMISSIONS = arrayOf(Manifest.permission.READ_CALENDAR, Manifest.permission.WRITE_CALENDAR)

    fun allowed(c: Context) = PERMISSIONS.all { c.checkSelfPermission(it) == PackageManager.PERMISSION_GRANTED }
  }
}

/** Android's own calendar prompt, asked the first time add_event needs it. It shows nothing itself and isn't exported; Deputy never taps the prompt. */
class CalendarAccessActivity : Activity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    showing = this
    if (answered == null) finish() else if (savedInstanceState == null) requestPermissions(PhoneCalendar.PERMISSIONS, 1)
  }

  override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) = finish()

  override fun onDestroy() {
    super.onDestroy()
    if (showing === this) showing = null
    if (isFinishing) answered?.complete(Unit)
  }

  companion object {
    private const val WAIT_MS = 2 * 60_000L
    @Volatile private var answered: CompletableDeferred<Unit>? = null
    @Volatile private var showing: CalendarAccessActivity? = null

    suspend fun ask(context: Context) {
      val done = CompletableDeferred<Unit>().also { answered = it }
      try {
        (DeputyAccessibilityService.instance ?: context).startActivity(Intent(context, CalendarAccessActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        withTimeoutOrNull(WAIT_MS) { done.await() }
      } finally {
        answered = null
        showing?.let { a -> a.runOnUiThread { a.finish() } } // the run stopped or nobody answered
      }
    }
  }
}
