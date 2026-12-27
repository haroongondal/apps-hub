package expo.modules.nexuslinks.android

import android.app.Activity
import android.app.DatePickerDialog
import android.app.TimePickerDialog
import android.content.DialogInterface
import android.text.format.DateFormat
import expo.modules.nexuslinks.core.DueTime
import java.time.Instant
import java.time.ZoneId

/** Android's own date dialog, then its time dialog. `done` is called once: with the due time, or null when no date was picked. */
object DueDialog {
  fun show(activity: Activity, from: Long, done: (Long?) -> Unit) {
    val start = Instant.ofEpochMilli(from).atZone(ZoneId.systemDefault())
    var picked = false
    DatePickerDialog(activity, { _, year, month, day ->
      picked = true
      askTime(activity) { minute -> done(DueTime.of(year, month + 1, day, minute, ZoneId.systemDefault())) }
    }, start.year, start.monthValue - 1, start.dayOfMonth).apply {
      setOnDismissListener { if (!picked) done(null) }
      show()
    }
  }

  // Leaving this dialog in any way keeps the date, for the whole day.
  private fun askTime(activity: Activity, done: (Int?) -> Unit) {
    var minute: Int? = null
    TimePickerDialog(activity, { _, h, m -> minute = h * 60 + m }, 9, 0, DateFormat.is24HourFormat(activity)).apply {
      setButton(DialogInterface.BUTTON_NEGATIVE, "No time") { d, _ -> d.dismiss() }
      setOnDismissListener { done(minute) }
      show()
    }
  }
}
