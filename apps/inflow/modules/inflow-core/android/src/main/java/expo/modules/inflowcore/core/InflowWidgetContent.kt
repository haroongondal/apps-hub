package expo.modules.inflowcore.core

import expo.modules.homewidget.R
import expo.modules.homewidget.core.WhenText
import expo.modules.homewidget.core.WidgetButton
import expo.modules.homewidget.core.WidgetContent
import expo.modules.homewidget.core.WidgetLine
import java.time.Instant
import java.time.ZoneId

/** The parts of Inflow the widget opens, each behind the fingerprint. `key` is what App.tsx reads; any other text opens Inflow as usual. */
enum class InflowPlace(val key: String) {
  TODOS("todos"), ADD_TODO("add-todo"), MONEY("money"), SEARCH("search"), MEDICINES("medicines");

  companion object {
    fun of(key: String?): InflowPlace? = entries.firstOrNull { it.key == key }
  }
}

/**
 * Holds the place the last widget tap asked for until App.tsx takes it, unlocked. In memory only: Android hands MainActivity its old intent again
 * when it rebuilds it, so a place kept there would open by itself later.
 */
object OpenPlaceInbox {
  private var place: InflowPlace? = null

  /** Null for a tap on the widget itself: Inflow opens as usual, and an older tap no longer counts. */
  @Synchronized
  fun put(p: InflowPlace?) {
    place = p
  }

  @Synchronized
  fun take(): InflowPlace? = place.also { place = null }
}

/**
 * What Inflow's home-screen widget shows. A home screen has no lock, so with the owner's switch off no amount and no to-do title is built at all.
 * Health is never here, whatever the switches say: [BriefingInputs.health] and [BriefingInputs.others] are not called.
 */
object InflowWidgetContent {
  /** "0" hides amounts and names; anything else shows them (the owner's choice, 2026-12-25). */
  const val META = "widgetPrivate"

  fun showsPrivate(meta: String?): Boolean = meta != "0"

  private val BUTTONS = listOf(
    WidgetButton(R.drawable.home_widget_ic_todo, "Add to-do", InflowPlace.ADD_TODO.key),
    WidgetButton(R.drawable.home_widget_ic_money, "Money", InflowPlace.MONEY.key),
    WidgetButton(R.drawable.home_widget_ic_search, "Search", InflowPlace.SEARCH.key),
    WidgetButton(R.drawable.home_widget_ic_medicine, "Medicines", InflowPlace.MEDICINES.key),
  )

  /** Nothing could be read (the store did not open): the buttons still work, and Inflow says what is wrong. */
  val UNREADABLE = WidgetContent("Inflow", emptyList(), BUTTONS, "Open Inflow to see what is due")

  fun build(inputs: BriefingInputs, suggestions: Int, showPrivate: Boolean, now: Long, zone: ZoneId): WidgetContent {
    val today = Instant.ofEpochMilli(now).atZone(zone).toLocalDate()
    fun startOf(plusDays: Long) = today.plusDays(plusDays).atStartOfDay(zone).toInstant().toEpochMilli()
    val lines = mutableListOf<WidgetLine>()

    if (showPrivate) {
      inputs.txns(startOf(0), startOf(1)).filter { it.direction == Direction.OUT && !it.own }
        .groupBy { it.currency }.mapValues { (_, l) -> l.sumOf { it.amountMinor } }.filterValues { it > 0 }.toSortedMap()
        .forEach { (currency, minor) -> lines += WidgetLine("Spent today", Briefing.money(currency, minor), InflowPlace.MONEY.key, short = "Spent") }
      inputs.todos(startOf(1)).sortedWith(compareBy({ it.dueAt }, { it.id })).forEach { t ->
        Briefing.clean(t.text, Briefing.MAX_TEXT).takeIf { it.isNotEmpty() }?.let { lines += WidgetLine(it, WhenText.day(t.dueAt, now, zone), InflowPlace.TODOS.key) }
      }
    } else {
      inputs.todosDue(0, startOf(1)).takeIf { it > 0 }?.let { n -> lines += WidgetLine(if (n == 1) "1 to-do due" else "$n to-dos due", target = InflowPlace.TODOS.key) }
    }
    inputs.due().filter { (it.kind == SuggestionKind.BILL && it.dueAt >= startOf(0)) || (it.kind == SuggestionKind.EVENT && it.dueAt > now) }
      .filter { it.dueAt < startOf(Briefing.SOON_DAYS) }.sortedWith(compareBy({ it.dueAt }, { it.id }))
      .forEach { d -> lines += if (d.kind == SuggestionKind.BILL) WidgetLine("Bill due", WhenText.day(d.dueAt, now, zone)) else WidgetLine("Meeting", WhenText.dayTime(d.dueAt, now, zone)) }
    if (suggestions > 0) lines += WidgetLine(if (suggestions == 1) "1 suggestion waiting" else "$suggestions suggestions waiting")

    return WidgetContent("Today", lines, BUTTONS, "Nothing due today")
  }
}
