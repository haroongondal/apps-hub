package expo.modules.inflowcore.core

import java.time.Instant
import java.time.LocalDateTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.DateTimeFormatterBuilder
import java.util.Locale

enum class Direction { IN, OUT }

data class Parsed(
  val direction: Direction, val amountMinor: Long, val currency: String,
  val account: String,
  val counterparty: String?,
  val txId: String?,
  val accountPartial: Boolean = false,   // account = "<Bank> <fewer than 4 digits>"
  val at: Long? = null,   // when the message says the money moved (an email can arrive hours or days later); null = it does not say
)

object Accounts {
  /** R17: a partial account becomes the one known "<Bank> NNNN" ending in its digits; otherwise unchanged. */
  fun resolve(p: Parsed, known: List<String>): Parsed {
    if (!p.accountPartial) return p
    val bank = p.account.substringBeforeLast(' ')
    val digits = p.account.substringAfterLast(' ')
    val hits = known.filter { it.substringBeforeLast(' ') == bank && it.substringAfterLast(' ').let { d -> d.length == 4 && d.endsWith(digits) } }.distinct()
    return if (hits.size == 1) p.copy(account = hits.single(), accountPartial = false) else p
  }
}

object BankParser {
  private val FLAGS = setOf(RegexOption.IGNORE_CASE, RegexOption.DOT_MATCHES_ALL)
  private const val AMT = "PKR\\s+([\\d,]+(?:\\.\\d+)?)"
  // Masked account numbers (0847-1***2310): only the last four digits are kept.
  private const val ACCT = "A/C:?\\s*[\\d*\\-x]*?(\\d{4})(?![\\d*\\-x])"

  // "... Credited to your A/C: 0847-1***2310 on 30-Nov-26 at 10:29:27": the SMS can come half an hour late, so the stated time lets its email join it.
  private val ALFALAH_CREDIT = Regex("$AMT\\s+Credited\\s+to\\s+your\\s+$ACCT(?:\\s+on\\s+(\\d{1,2}-[A-Za-z]{3}-\\d{2})\\s+at\\s+(\\d{1,2}:\\d{2}:\\d{2}))?", FLAGS)
  private val ALFALAH_DEBIT = Regex(
    "Debit\\s+Card\\s+against\\s+$ACCT\\s+is\\s+charged\\s+for\\s+$AMT\\s+on\\s+.+?\\s+at\\s+\\d{1,2}:\\d{2}(?::\\d{2})?\\s+at\\s+(.+?)\\.?\\s*$",
    FLAGS,
  )
  private val UBL_RAAST = Regex(
    "$AMT\\s+received\\s+from\\s+(.+?)\\s+in\\s+your\\s+UBL\\s+A/C\\s*\\*?(\\d{4})(?!\\d)(?:.*?Tx\\s*ID\\s*:?\\s*(\\d+))?",
    FLAGS,
  )
  // Bank emails (HtmlText output or the raw text): "PKR." and no gap are allowed after the currency.
  private const val EMAIL_AMT = "PKR\\.?\\s*([\\d,]+(?:\\.\\d+)?)"
  // Each part is atomic ("(?>…)"): the first "via Raast", "Account Details:" and masked number after the one before is the one, so a long
  // email repeating the start with no "Transaction ID" is not retried with every later part (that took minutes and stalled the sync).
  private val UBL_RAAST_OUT = Regex(
    "You\\s+paid\\s+$EMAIL_AMT\\s+to\\s+(?>(.+?)\\s+via\\s+Raast)(?>.*?Account\\s+Details:)(?>.*?-\\s*(\\d*\\*+\\d{1,4})(?![\\d*])).*?Transaction\\s+ID:\\s*(\\d+)",
    FLAGS,
  )
  // The same mail prints the payment's own time ("Date: 23-Oct-2026 Time: 06:53:20 PM"); it can arrive half an hour later.
  private val UBL_TIME = Regex("Date:\\s*(\\d{1,2}-[A-Za-z]{3}-\\d{4})\\s+Time:\\s*(\\d{1,2}:\\d{2}:\\d{2})\\s*([AP]M)", RegexOption.IGNORE_CASE)
  // UBL's second mail about a Raast transfer, hours later, with the day but no time and no Transaction ID (Dedup.ublSecondMail joins it).
  // Its other types (1BILL, cash, card) have no first mail, so they stay with the AI. The possessive spaces keep a mail full of spaces from being retried at every one.
  private val UBL_DIGITAL_RAAST = Regex(
    "Transfer\\s+Debit\\s+transaction\\s+of\\s+$EMAIL_AMT\\s+was\\s+made\\s+in\\s+your\\s+Account\\s+No:\\s*\\d*\\*+(\\d{1,4})(?![\\d*])" +
      "(?>.*?\\bon\\s+[A-Za-z]+day\\s+([A-Za-z]+\\s+\\d{1,2},\\s+\\d{4}))(?>.*?Transaction\\s+description:)\\s*+RAAST\\s++P2P\\s++FT\\s++TO\\s++(\\S(?:.{0,78}?\\S)?)\\s++ACCT:",
    FLAGS,
  )
  // Alfalah's "Account Transaction Details" email, any type (POS, Funds Transfer, Bill Payment, IBFT ...): Tax/Charges also shows "PKR 0.0000/-",
  // so the amount must follow the Amount label. The masked number may carry a dash (****0847-1******2310). Each part is atomic, as above.
  private val ALFALAH_EMAIL = Regex(
    "Account/IBAN\\s+[\\d*\\-]*?(\\d{4})(?![\\d*\\-])(?>.*?Transaction\\s+Type\\s+([A-Za-z][A-Za-z &/\\-]*?)\\s*(?:\\n|Tax\\b|Orbits\\b|Amount\\b))" +
      ".*?\\bAmount\\s+$EMAIL_AMT\\s*/-",
    FLAGS,
  )
  // Only the plain "Credit" type is known as money in; other incoming-sounding types ("Credit Card Payment", "Refund") go to the AI rather than the pattern guessing a direction.
  private val INBOUND_TYPE = Regex("credit|receiv|inward|deposit|refund|revers", RegexOption.IGNORE_CASE)
  // "Thursday, December 17, 2026 | 2:52 PM": Pakistan time, as the bank writes it.
  private val EMAIL_TIME = Regex("([A-Z][a-z]+\\s+\\d{1,2},\\s+\\d{4})\\s*\\|\\s*(\\d{1,2}:\\d{2}\\s*[AP]M)", RegexOption.IGNORE_CASE)
  private val EMAIL_TIME_FORMAT = DateTimeFormatterBuilder().parseCaseInsensitive().appendPattern("MMMM d, yyyy h:mm a").toFormatter(Locale.ENGLISH)
  private val PAKISTAN = ZoneId.of("Asia/Karachi")
  private val UBL_TIME_FORMAT = DateTimeFormatterBuilder().parseCaseInsensitive().appendPattern("d-MMM-yyyy h:mm:ss a").toFormatter(Locale.ENGLISH)
  private val SMS_TIME_FORMAT = DateTimeFormatterBuilder().parseCaseInsensitive().appendPattern("d-MMM-yy H:mm:ss").toFormatter(Locale.ENGLISH)
  // Alfalah SMS (stage 4b): "BAF"/"BAFL" before A/C is optional; UBL stays with UBL_RAAST.
  private const val FROM_ACCT = "(?:BAFL?\\s+)?$ACCT"
  private val ALFALAH_DEBITED = Regex("$AMT\\s+Debited\\s+from\\s+your\\s+$FROM_ACCT", FLAGS)
  private val ALFALAH_OUT = Regex(
    "$AMT\\s+(?:has\\s+been\\s+)?(?:transferred|paid|sent)\\s+to\\s+(.+?)\\s+from\\s+your\\s+$FROM_ACCT(.*)", FLAGS,
  )
  private val ALFALAH_IN = Regex("$AMT\\s+received\\s+from\\s+(.+?)\\s+in\\s+your\\s+$FROM_ACCT(.*)", FLAGS)
  private val TX_ID = Regex("\\bTx\\b(?:\\s+ID\\b)?\\s*:?\\s*([A-Za-z0-9]{6,})", RegexOption.IGNORE_CASE)
  // "... Raast ID PK***0012", "... Raast ID PK***: 1006" and a name saved before this rule ("... Raast ID"): the masked IBAN and its label are not part of the name.
  private val MASKED_IBAN = Regex("\\s*(?:Raast\\s+ID\\b\\s*(?:PK\\*+:?\\s*\\d+)?|PK\\*+:?\\s*\\d+)$", RegexOption.IGNORE_CASE)
  private val CONSUMER_ID = Regex("\\s+Consumer\\s+ID\\b.*$", FLAGS)
  private val ALFALAH_REF = Regex("Ref#\\s*([A-Za-z0-9]+)")
  private val SPACES = Regex("\\s+")

  fun parse(text: String): Parsed? {
    ALFALAH_CREDIT.find(text)?.let { m ->
      return parsed(Direction.IN, m.groupValues[1], "Alfalah ${m.groupValues[2]}", null, null)
        ?.copy(at = m.groups[3]?.let { smsTime(it.value, m.groupValues[4]) })
    }
    ALFALAH_DEBIT.find(text)?.let { m ->
      val merchant = m.groupValues[3].replace(SPACES, " ").trim()
      return parsed(Direction.OUT, m.groupValues[2], "Alfalah ${m.groupValues[1]}", merchant.ifEmpty { null }, null)
    }
    UBL_RAAST.find(text)?.let { m ->
      return parsed(Direction.IN, m.groupValues[1], "UBL ${m.groupValues[3]}", ublName(m.groupValues[2]), m.groups[4]?.value)
    }
    UBL_RAAST_OUT.find(text)?.let { m ->
      val shown = m.groupValues[3]
      val digits = if ('*' in shown) shown.substringAfterLast('*') else shown.takeLast(4)
      if (digits.isEmpty()) return null
      return parsed(Direction.OUT, m.groupValues[1], "UBL $digits", ublName(m.groupValues[2]), m.groupValues[4], digits.length < 4)
        ?.copy(at = UBL_TIME.find(text, m.range.first)?.let { t -> stated("${t.groupValues[1]} ${t.groupValues[2]} ${t.groupValues[3]}", UBL_TIME_FORMAT) })
    }
    UBL_DIGITAL_RAAST.find(text)?.let { m ->
      val digits = m.groupValues[2]
      val name = ublName(m.groupValues[4])?.let { it.substringBeforeLast(' ', it) }   // the last word is the bank ("... MCB")
      return parsed(Direction.OUT, m.groupValues[1], "UBL $digits", name, null, digits.length < 4)
        ?.copy(at = stated(m.groupValues[3].replace(SPACES, " ") + " 12:00 PM", EMAIL_TIME_FORMAT))   // only the day is known: noon stands for it
    }
    ALFALAH_EMAIL.find(text)?.let { m ->
      val type = m.groupValues[2].trim()
      val direction = if (type.equals("Credit", ignoreCase = true)) Direction.IN else if (INBOUND_TYPE.containsMatchIn(type)) return null else Direction.OUT
      return parsed(direction, m.groupValues[3], "Alfalah ${m.groupValues[1]}", null, ALFALAH_REF.find(text)?.groupValues?.get(1))
        ?.copy(at = emailTime(text))
    }
    ALFALAH_DEBITED.find(text)?.let { m ->
      return parsed(Direction.OUT, m.groupValues[1], "Alfalah ${m.groupValues[2]}", null, null)
    }
    for ((re, direction) in listOf(ALFALAH_OUT to Direction.OUT, ALFALAH_IN to Direction.IN)) {
      val m = re.find(text) ?: continue
      return parsed(direction, m.groupValues[1], "Alfalah ${m.groupValues[3]}", cleanName(m.groupValues[2]), TX_ID.find(m.groupValues[4])?.groupValues?.get(1))
    }
    return null
  }

  private fun emailTime(text: String): Long? {
    val m = EMAIL_TIME.find(text) ?: return null
    val clock = m.groupValues[2].replace(SPACES, "").let { it.dropLast(2) + " " + it.takeLast(2) }
    val words = m.groupValues[1].replace(SPACES, " ") + " " + clock
    return stated(words, EMAIL_TIME_FORMAT)
  }

  private fun stated(words: String, format: DateTimeFormatter): Long? =
    runCatching { LocalDateTime.parse(words, format).atZone(PAKISTAN).toInstant().toEpochMilli() }.getOrNull()

  /** The Pakistan day this time falls on, from its midnight to its last millisecond. */
  fun dayOf(at: Long): LongRange {
    val start = Instant.ofEpochMilli(at).atZone(PAKISTAN).toLocalDate().atStartOfDay(PAKISTAN)
    return start.toInstant().toEpochMilli() until start.plusDays(1).toInstant().toEpochMilli()
  }

  private fun smsTime(date: String, clock: String): Long? = stated("$date $clock", SMS_TIME_FORMAT)

  // A name of only spaces ("received from   in your UBL A/C") is no name: a blank one would show empty and keep a later message's name out.
  private fun ublName(raw: String): String? = raw.replace(SPACES, " ").trim().ifEmpty { null }

  /** A bank name as the SMS patterns clean it; Ledger.repairDuplicates uses it on names saved by an older pattern. */
  fun cleanName(raw: String): String? =
    raw.replace(SPACES, " ").trim().replace(CONSUMER_ID, "").replace(MASKED_IBAN, "").trim().ifEmpty { null }

  private fun parsed(
    d: Direction, amount: String, account: String, counterparty: String?, txId: String?, partial: Boolean = false,
  ): Parsed? {
    val minor = minor(amount) ?: return null
    return Parsed(d, minor, "PKR", account, counterparty, txId, partial)
  }

  private fun minor(amount: String): Long? {
    val whole = amount.substringBefore('.').replace(",", "")
    val frac = amount.substringAfter('.', "")
    // More than two decimals is not a bank amount; skipping beats guessing money.
    if (frac.length > 2 || whole.isEmpty()) return null
    val w = whole.toLongOrNull() ?: return null
    if (w > Long.MAX_VALUE / 100 - 1) return null
    return w * 100 + frac.padEnd(2, '0').toLong()
  }
}
