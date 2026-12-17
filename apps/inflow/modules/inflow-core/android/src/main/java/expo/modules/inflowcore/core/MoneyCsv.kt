package expo.modules.inflowcore.core

import java.math.BigDecimal
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.util.Locale

enum class ExportRange { MONTH, THREE_MONTHS, YEAR, ALL }

/**
 * P4: the ledger as a CSV the owner saves through the system file picker, only on their tap. One row per transaction, oldest first:
 * no message text, no codes, nothing from the health tables. The account keeps at most its last four digits (AccountLabel). RFC 4180
 * quoting, CRLF line ends, UTF-8 with a byte order mark so Excel shows Urdu names. A text cell that starts like a formula gets a leading
 * apostrophe, so a bank text such as "=HYPERLINK(...)" stays text in a spreadsheet.
 */
object MoneyCsv {
  const val WARNING = "This file is plain text. Anyone who opens it can see your payments and balances."
  const val BOM = "﻿"
  val HEADER = listOf("date", "direction", "amount", "currency", "counterparty", "account", "category", "source", "own transfer")
  private val FORMULA_START = setOf('=', '+', '-', '@', '\t', '\r')
  private val CONTROL = Regex("[\\p{Cc}&&[^\\n]]")

  fun range(name: String): ExportRange? = ExportRange.values().firstOrNull { it.name.equals(name, ignoreCase = true) }

  /** [from, to) in epoch ms, local months: this month, this month and the two before, since 1 January, or everything. */
  fun bounds(range: ExportRange, now: Long, zone: ZoneId): Pair<Long, Long> {
    val today = Instant.ofEpochMilli(now).atZone(zone).toLocalDate()
    val from: LocalDate? = when (range) {
      ExportRange.MONTH -> today.withDayOfMonth(1)
      ExportRange.THREE_MONTHS -> today.withDayOfMonth(1).minusMonths(2)
      ExportRange.YEAR -> today.withDayOfYear(1)
      ExportRange.ALL -> null
    }
    return (from?.atStartOfDay(zone)?.toInstant()?.toEpochMilli() ?: Long.MIN_VALUE) to Long.MAX_VALUE
  }

  fun fileName(range: ExportRange, now: Long, zone: ZoneId): String =
    "inflow-money-${range.name.lowercase(Locale.ROOT).replace('_', '-')}-${Instant.ofEpochMilli(now).atZone(zone).toLocalDate()}.csv"

  fun build(txns: List<Txn>, zone: ZoneId): String = buildString {
    append(BOM)
    append(line(HEADER))
    for (t in txns) {
      append(
        line(
          listOf(
            Instant.ofEpochMilli(t.at).atZone(zone).toLocalDate().toString(),
            t.direction.name.lowercase(Locale.ROOT),
            BigDecimal.valueOf(t.amountMinor, 2).toPlainString(),
            t.currency,
            text(t.label ?: t.counterparty ?: ""),
            text(AccountLabel.of(t.account)),
            text(t.category ?: ""),
            source(t),
            if (t.own) "yes" else "no",
          ),
        ),
      )
    }
  }

  /** AI when only the AI read it; else where it came from: SMS, Gmail or a notification (a bank app's push). */
  fun source(t: Txn): String {
    if (t.byAi) return "AI"
    val names = t.channels.map {
      when (it) {
        Channel.SMS, Channel.SMS_NOTIFICATION -> "SMS"
        Channel.EMAIL, Channel.EMAIL_NOTIFICATION -> "Gmail"
        Channel.NOTIFICATION -> "Notification"
      }
    }.toSortedSet()
    return names.joinToString(" and ")
  }

  private fun text(s: String): String {
    val clean = s.replace(CONTROL, " ").trim()
    return if (clean.isNotEmpty() && clean[0] in FORMULA_START) "'$clean" else clean
  }

  private fun line(cells: List<String>): String = cells.joinToString(",") { quote(it) } + "\r\n"

  private fun quote(cell: String): String =
    if (cell.any { it == ',' || it == '"' || it == '\n' || it == '\r' }) "\"" + cell.replace("\"", "\"\"") + "\"" else cell
}
