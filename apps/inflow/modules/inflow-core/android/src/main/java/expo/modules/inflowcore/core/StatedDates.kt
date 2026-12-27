package expo.modules.inflowcore.core

import java.time.DayOfWeek
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.LocalTime
import java.time.ZoneId
import java.time.temporal.ChronoUnit
import java.time.temporal.TemporalAdjusters

/**
 * The days a message itself names, by plain rules: "31 Dec", "December 31, 2026", "31-12-2026", "2026-12-31", "today", "tomorrow", "by Friday".
 * A to-do gets a date only from here. Whatever could mean two days ("next Friday", "kal", 01/05/2027) names none and makes the message unsure,
 * so the owner is asked instead. Quoted text of an older message is not read.
 */
object StatedDates {
  private val MONTHS = listOf("jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec")
  private val URDU_MONTHS = listOf("جنوری", "فروری", "مارچ", "اپریل", "مئی", "جون", "جولائی", "اگست", "ستمبر", "اکتوبر", "نومبر", "دسمبر")
  private const val MONTH = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?|جنوری|فروری|مارچ|اپریل|مئی|جون|جولائی|اگست|ستمبر|اکتوبر|نومبر|دسمبر)"
  private const val YEAR = "(?:[\\s,]+(\\d{4})(?![\\d:])|-(\\d{4}|\\d{2})(?!\\d))?"   // two digits only as "31-Dec-26": in "6 Jan 11 am" they are an hour
  private const val B = "(?<![\\p{L}\\d./-])"
  private const val E = "(?![\\p{L}\\d])"
  private val IGNORE = RegexOption.IGNORE_CASE

  private val DAY_MONTH = Regex("$B(\\d{1,2})(?:st|nd|rd|th)?(?:\\s+of)?[\\s-]*$MONTH$E$YEAR", IGNORE)
  private val MONTH_DAY = Regex("(?<!\\d[\\s-]{0,3})(?<!\\d(?:st|nd|rd|th)[\\s-]{0,3})$B$MONTH$E\\.?\\s*(\\d{1,2})(?:st|nd|rd|th)?$E(?![:.]\\d)(?:,?\\s+(\\d{4}))?", IGNORE)
  private val NUMERIC = Regex("$B(\\d{1,2})[-/.](\\d{1,2})[-/.](\\d{4}|\\d{2})(?![\\d/.-]*\\d)")
  private val ISO = Regex("$B(\\d{4})-(\\d{2})-(\\d{2})(?!\\d)")
  private const val WEEKDAYS = "monday|tuesday|wednesday|thursday|friday|saturday|sunday"
  private val UNSURE = Regex("$B(?:(?:next|coming)\\s+(?:week|month|year|$WEEKDAYS)|kal|parson|week-?end|end\\s+of\\s+(?:the\\s+|this\\s+)?(?:week|month|year)|(?:in|within|after)\\s+\\d+\\s+(?:day|week|month)s?|کل|پرسوں)$E", IGNORE)
  private val AFTER_TOMORROW = Regex("${B}day after tomorrow$E", IGNORE)
  private val REPLY_HEADER = Regex("\\bOn\\s+(?:(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*,?\\s+)?(?:\\d|[a-z]{3,9}\\.?\\s+\\d)[\\s\\S]{0,200}?\\bwrote:", IGNORE)
  private val ORIGINAL = Regex("-{2,}\\s*original message\\s*-{2,}", IGNORE)

  private val TODAY = Regex("$B(today|tonight|aaj|آج)$E", IGNORE)
  private val TOMORROW = Regex("(?<!day after )$B(tomorrow)$E", IGNORE)
  private val WEEKDAY = Regex("(?<!last )(?<!next )(?<!previous )(?<!every )$B($WEEKDAYS)$E", IGNORE)
  private val TIME = Regex("(?<![\\d:.,/-])(\\d{1,2})(?:[:.](\\d{2}))?\\s*(a\\.?m\\b\\.?|p\\.?m\\b\\.?)|(?<![\\d:.,/-])([01]?\\d|2[0-3]):([0-5]\\d)(?![\\d:])", IGNORE)

  // A full stop ends a sentence only before a new one: not in "31 Dec, 5.30 pm" or "Rs. 500".
  private val SENTENCE = Regex("(?<=[.!?۔])\\s+(?=[\\p{Lu}\\p{Lo}])|\\n+")
  private val ASKS = Regex(
    "$B(?:please|pls|plz|kindly|pay|payable|due|send|submit|reply|respond|confirm|call|bring|collect|return|renew|book|complete|fill|sign|visit|apply|register|deadline|last date|must|need(?:s|ed)? to|have to|remember|don['’]?t forget|by|before|until|tak|zaroor|آخری تاریخ|براہ|تک|ضرور)$E",
    IGNORE,
  )

  /** The days still to come that a message names, today included. [unsure]: it also speaks of a day that could be more than one. */
  class Named(val days: Set<LocalDate>, val unsure: Boolean)

  /** What the sender wrote, without the older message a reply quotes. */
  private fun own(text: String): String {
    val s = ORIGINAL.find(text)?.let { text.take(it.range.first) } ?: text
    val marked = s.lines().any { it.trimStart().startsWith(">") }
    val header = REPLY_HEADER.find(s) ?: return s.lines().filterNot { it.trimStart().startsWith(">") }.joinToString("\n")
    return if (marked) s.replace(REPLY_HEADER, "").lines().filterNot { it.trimStart().startsWith(">") }.joinToString("\n") else s.take(header.range.first)
  }

  /** True when the numeric dates in these texts put the day first, false when the month, null when they do not show it (or show both). */
  private fun dayFirst(texts: List<String>): Boolean? =
    texts.flatMap { NUMERIC.findAll(Digits.ascii(it)) }.mapNotNull { m -> if (m.groupValues[1].toInt() > 12) true else if (m.groupValues[2].toInt() > 12) false else null }.toSet().singleOrNull()

  /** [sameSender]: other messages of this sender, which show how it writes a date. */
  fun read(text: String, sent: Long, zone: ZoneId, sameSender: List<String> = emptyList()): Named {
    val s = Digits.ascii(own(text))
    val from = Instant.ofEpochMilli(sent).atZone(zone).toLocalDate()
    var unsure = UNSURE.containsMatchIn(s)
    fun day(year: String?, month: Int, day: String): LocalDate? = runCatching {
      val y = year?.toInt()?.let { if (it < 100) 2000 + it else it }
      if (y != null) LocalDate.of(y, month, day.toInt())
      // No year: the one that puts the day nearest to the message, so "15 Nov" read in December is the day that has just gone.
      else (-1L..1L).mapNotNull { runCatching { LocalDate.of(from.year + it.toInt(), month, day.toInt()) }.getOrNull() }.minByOrNull { Math.abs(ChronoUnit.DAYS.between(from, it)) }
    }.getOrNull()
    fun month(name: String) = (MONTHS.indexOf(name.lowercase().take(3)).takeIf { it >= 0 } ?: URDU_MONTHS.indexOf(name)) + 1
    val dayFirst = dayFirst(listOf(s) + sameSender)
    fun numeric(a: String, b: String, year: String): LocalDate? = when {
      a.toInt() > 12 || a.toInt() == b.toInt() || dayFirst == true -> day(year, b.toInt(), a)
      b.toInt() > 12 || dayFirst == false -> day(year, a.toInt(), b)
      else -> null.also { unsure = true }
    }
    val found = ISO.findAll(s).map { m -> day(m.groupValues[1], m.groupValues[2].toInt(), m.groupValues[3]) }.toList() +
      DAY_MONTH.findAll(s).filter { it.groupValues[2] != "may" }   // "a fee of Rs 5 may apply"
        .map { m -> day((m.groupValues[3] + m.groupValues[4]).ifEmpty { null }, month(m.groupValues[2]), m.groupValues[1]) } +
      MONTH_DAY.findAll(s).map { m -> day(m.groupValues[3].ifEmpty { null }, month(m.groupValues[1]), m.groupValues[2]) } +
      NUMERIC.findAll(s).map { m -> numeric(m.groupValues[1], m.groupValues[2], m.groupValues[3]) } +
      TODAY.findAll(s).map { from } + TOMORROW.findAll(s).map { from.plusDays(1) } + AFTER_TOMORROW.findAll(s).map { from.plusDays(2) } +
      // A weekday is the next one; on that same weekday it could be today or a week from now.
      WEEKDAY.findAll(s).map { m -> DayOfWeek.valueOf(m.groupValues[1].uppercase()).let { d -> if (d == from.dayOfWeek) null.also { unsure = true } else from.with(TemporalAdjusters.next(d)) } }
    return Named(found.filterNotNull().filter { !it.isBefore(from) }.toSet(), unsure)
  }

  fun times(text: String): Set<LocalTime> = TIME.findAll(Digits.ascii(own(text))).mapNotNull { m ->
    val (h, min, half, h24, min24) = m.destructured
    runCatching {
      if (half.isEmpty()) LocalTime.of(h24.toInt(), min24.toInt())
      else LocalTime.of(h.toInt().also { require(it in 1..12) } % 12 + if (half[0].lowercaseChar() == 'p') 12 else 0, min.ifEmpty { "0" }.toInt())
    }.getOrNull()
  }.toSet()

  /**
   * The due time of a to-do read from a message. [picked] is the day (and time) the AI chose, [only] says it is the message's only to-do.
   * The AI's day when the message names it. With none from the AI, the one day named, if it is ahead, stands in a sentence that asks for
   * something, the to-do is the only one and nothing in the message is unsure. Else none. A time is kept only when the AI chose it and the message states it; a day alone is its last minute
   * (TodoReminders.allDay).
   */
  fun due(text: String, sent: Long, picked: LocalDateTime?, only: Boolean, zone: ZoneId, sameSender: List<String> = emptyList()): Long? {
    val named = read(text, sent, zone, sameSender)
    val today = Instant.ofEpochMilli(sent).atZone(zone).toLocalDate()
    val day = if (picked != null) picked.toLocalDate().takeIf { it in named.days }
    else named.days.singleOrNull()?.takeIf { d ->
      only && !named.unsure && d.isAfter(today) && own(text).split(SENTENCE).any { s -> ASKS.containsMatchIn(s) && d in read(s, sent, zone, sameSender + text).days }
    }
    val time = picked?.toLocalTime()?.takeIf { it in times(text) } ?: LocalTime.of(23, 59)
    return day?.atTime(time)?.atZone(zone)?.toInstant()?.toEpochMilli()
  }
}
