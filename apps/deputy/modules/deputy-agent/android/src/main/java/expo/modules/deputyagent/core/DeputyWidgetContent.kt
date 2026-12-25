package expo.modules.deputyagent.core

import expo.modules.homewidget.R
import expo.modules.homewidget.core.WhenText
import expo.modules.homewidget.core.WidgetButton
import expo.modules.homewidget.core.WidgetContent
import expo.modules.homewidget.core.WidgetLine
import java.time.Instant
import java.time.ZoneId

/** What Deputy's home-screen widget shows: names the owner gave, never a task's text, a step or anything a run saw. Its taps open screens; Stop is the one direct action. */
object DeputyWidgetContent {
  const val STOP = "stop"
  private const val TASK = "task:"

  fun build(serviceOn: Boolean, running: Boolean, needsOk: Boolean, schedules: List<Schedule>, tasks: List<SavedTask>, drafts: List<Draft>, now: Long, zone: ZoneId): WidgetContent {
    val waiting = LinkRows.waiting(null, schedules, emptyList(), drafts, Instant.ofEpochMilli(now), zone).map { r ->
      if (r.state == LinkRows.SCHEDULED) WidgetLine(r.label, WhenText.dayTime(r.dueAt!!, now, zone), QuickOpen.ACTION_OPEN_REPEATING) else WidgetLine(r.label, "Draft")
    }
    return WidgetContent(
      title = when {
        running && needsOk -> "Needs your OK"
        running -> "Working on a task"
        !serviceOn -> "Deputy is off"
        else -> "Ready"
      },
      lines = waiting + tasks.map { WidgetLine(it.name, "Saved", TASK + it.id) },
      buttons = listOf(
        if (running) WidgetButton(R.drawable.home_widget_ic_stop, "Stop", STOP) else WidgetButton(R.drawable.home_widget_ic_add, "New task", QuickOpen.ACTION_NEW_DRAFT),
        WidgetButton(R.drawable.home_widget_ic_saved, "Saved", QuickOpen.ACTION_OPEN_SAVED),
        WidgetButton(R.drawable.home_widget_ic_history, "History", QuickOpen.ACTION_OPEN_HISTORY),
        WidgetButton(R.drawable.home_widget_ic_repeating, "Repeating", QuickOpen.ACTION_OPEN_REPEATING),
      ),
      empty = "No tasks saved yet",
    )
  }

  /** The saved task a line stands for, or null when the target is something else. */
  fun taskId(target: String?): String? = target?.takeIf { it.startsWith(TASK) }?.removePrefix(TASK)?.takeIf(QuickOpen::isTaskId)
}
