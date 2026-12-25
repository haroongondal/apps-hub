package expo.modules.nexuslinks.core

import expo.modules.homewidget.R
import expo.modules.homewidget.core.WhenText
import expo.modules.homewidget.core.WidgetButton
import expo.modules.homewidget.core.WidgetContent
import expo.modules.homewidget.core.WidgetLine
import java.time.ZoneId

/**
 * What Nexus's home-screen widget shows: the titles of the owner's items due in the next 7 days, from files/widget.json (same format as today.json,
 * written by src/nexus/today-share.ts whatever the sharing switch says, and never served to another app), and five buttons.
 */
object NexusWidgetContent {
  const val FILE = "widget.json"
  const val DAYS = 7L   // the file holds more (WIDGET_DAYS in src/nexus/today.ts), so the list stays right between openings

  // The links ShortcutLinks (audio-chunks) lets through; launcher-shortcuts.test.ts checks them.
  private val BUTTONS = listOf(
    WidgetButton(R.drawable.home_widget_ic_note, "Note", "pdfeditor://?capture=note"),
    WidgetButton(R.drawable.home_widget_ic_voice, "Voice", "pdfeditor://?capture=voice"),
    WidgetButton(R.drawable.home_widget_ic_meeting, "Meeting", "pdfeditor://meeting"),
    WidgetButton(R.drawable.home_widget_ic_scan, "Scan", "pdfeditor://scan/capture"),
    WidgetButton(R.drawable.home_widget_ic_ask, "Ask", "pdfeditor://?capture=ask"),
  )

  fun build(file: String?, now: Long, zone: ZoneId): WidgetContent =
    WidgetContent("Due soon", ProvidedRows.today(file, now, zone, DAYS).map { WidgetLine(it.title, WhenText.day(it.dueAt, now, zone)) }, BUTTONS, if (file == null) "Open Nexus to see what is due" else "Nothing due this week")
}
