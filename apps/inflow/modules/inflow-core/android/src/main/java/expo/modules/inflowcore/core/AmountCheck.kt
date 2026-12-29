package expo.modules.inflowcore.core

/** Whether an AI's answer names only amounts that were in what Inflow sent it: one it added up, rounded or put in another currency is never shown. */
object AmountCheck {
  private const val CODES = "PKR|INR|USD|EUR|GBP|AED|SAR|QAR|OMR|KWD|BHD|CAD|AUD|CNY|JPY|CHF|MYR|SGD|THB"
  private const val MARK = "(?:US|HK|A|C|S)\\$|[₹₨$€£]|(?i:rs\\.?|dhs?\\.?|rupees?|dollars?|euros?|pounds?|dirhams?|riyals?)|(?:$CODES)|روپ\\p{L}*"
  private const val NUMBER = "\\d[\\d,]*(?:\\.\\d+)?"
  // A mark between two numbers belongs to the second one ("in 2026, PKR 500", an account "1111" before the next line's "USD 20").
  private val TOKEN = Regex("(?<!\\p{L})($MARK)[ \\t]*($NUMBER)|($NUMBER)(?:[ \\t]*($MARK|/-|%|(?i:percent))(?!\\p{L})(?!\\s*\\d))?")
  private val MARKS = Regex("(?<!\\p{L})(?:$MARK)(?!\\p{L})", RegexOption.IGNORE_CASE)
  private val SCALED = Regex("\\d\\s*k\\b|\\b(hundred|thousand|lakh|lac|million|crore|billion)s?\\b|ہزار|لاکھ|کروڑ", RegexOption.IGNORE_CASE)

  const val MONTH = "(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?"
  private val DATE_BEFORE = Regex("(?:(?<!\\p{L})$MONTH\\s+|\\d[-/:])$", RegexOption.IGNORE_CASE)
  private val DATE_AFTER = Regex("^(?:(?:st|nd|rd|th)\\b|(?:st|nd|rd|th)?(?:\\s+of)?[\\s-]*$MONTH(?!\\p{L})|[-/:]\\d|\\s*[ap]\\.?m\\b)", RegexOption.IGNORE_CASE)

  /** Not money: what health answers count, lengths of time, and messages. */
  private val UNIT = Regex("^\\s*(?:steps?|hours?|hrs?|h|minutes?|mins?|bpm|beats?|km|days?|weeks?|months?|years?|messages?|emails?|texts?|chats?)\\b", RegexOption.IGNORE_CASE)
  private val LIST_BEFORE = Regex("(?:^|\\n)\\s*$")
  private val LIST_IN_LINE = Regex("(?:^|[\\s,;:])$")

  // A count of payments is a sum too: the AI sees only part of them.
  private const val COUNTED = "times|payments?|transactions?|transfers?|purchases?|orders?|visits?"
  private val COUNT_AFTER = Regex("^\\s*(?:$COUNTED)\\b", RegexOption.IGNORE_CASE)
  private val COUNT_IN_WORDS = Regex(
    "\\b(?:twice|thrice)\\b|\\b(?:two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|(?:thir|four|fif|six|seven|eigh|nine)teen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)(?:[\\s-]\\p{L}+)?\\s+(?:$COUNTED|rupees|dollars)\\b",
    RegexOption.IGNORE_CASE,
  )

  private class Said(val amount: Long?, val raw: String, val currency: String?, val date: Boolean, val listed: Boolean, val after: String)

  /**
   * [facts]: the messages and payments the AI was sent, never the question (a number copied from it proves nothing). [money]: a question about
   * payments, where every number must be in [facts] and only days, times and years pass; else only what is written like money is checked.
   */
  fun passes(answer: String, facts: String, money: Boolean = false): Boolean {
    val said = Digits.ascii(asRead(answer))
    val source = Digits.ascii(facts)
    if (SCALED.findAll(said).any { !source.contains(it.value, ignoreCase = true) }) return false
    if (money && COUNT_IN_WORDS.containsMatchIn(said)) return false
    val known = numbers(source).filter { !it.date }
    val currencies = currencies(facts) + "PKR"
    return numbers(said).all { n ->
      if (money && COUNT_AFTER.containsMatchIn(n.after)) return@all false
      // Too many decimals to be money: only as it was sent.
      if (n.amount == null) return@all source.contains(n.raw)
      if (n.currency != null && n.currency != PERCENT && n.currency !in currencies) return@all false
      known.any { it.amount == n.amount && (n.currency == null || n.currency == PERCENT || it.currency == null || it.currency == n.currency) } ||
        n.date || n.listed || UNIT.containsMatchIn(n.after) || (!money && !likeMoney(n))
    }
  }

  /** The currencies a text names, by a code, a word or a sign. */
  fun currencies(text: String): Set<String> = MARKS.findAll(Digits.ascii(text)).map { currency(it.value) }.toSet()

  private val MARKDOWN = Regex("[*_`~\\\\]")

  /** The answer without its markdown: "**3** payments" is a count like any other, and a sign in one table cell belongs to the number in the next. */
  private fun asRead(answer: String): String = answer.replace(MARKDOWN, "").replace('|', ' ')

  private fun numbers(text: String): List<Said> = TOKEN.findAll(text).map { m ->
    val number = m.groups[2] ?: m.groups[3]!!
    val raw = number.value.trimEnd(',')
    val mark = (m.groups[1] ?: m.groups[4])?.value?.let(::currency)
    val before = text.substring(maxOf(0, number.range.first - 14), number.range.first)
    val after = text.substring(number.range.last + 1)
    // "1. " at the start of a line, or "2) " anywhere.
    val listed = mark == null && raw.length <= 2 && (LIST_BEFORE.containsMatchIn(before) && Regex("^[.)]\\s").containsMatchIn(after) || LIST_IN_LINE.containsMatchIn(before) && after.startsWith(")"))
    val year = raw.length == 4 && raw.toIntOrNull() in 1900..2100
    Said(Amounts.inText(raw).singleOrNull(), raw, mark, mark == null && (year || DATE_BEFORE.containsMatchIn(before) || DATE_AFTER.containsMatchIn(after)), listed, after)
  }.toList()

  private fun likeMoney(n: Said): Boolean = n.currency != null || ',' in n.raw || n.amount!! % 100 != 0L || n.amount >= 1_000_00

  private const val PERCENT = "%"

  /** Each way of writing a currency as its code. "Rs" is the Pakistani rupee here; the Indian sign is not. */
  private fun currency(mark: String): String = when (val m = mark.lowercase().trimEnd('.')) {
    "₨", "rs", "rupee", "rupees", "/-" -> "PKR"
    "₹" -> "INR"
    "$", "us$", "dollar", "dollars" -> "USD"
    "hk$" -> "HKD"
    "a$" -> "AUD"
    "c$" -> "CAD"
    "s$" -> "SGD"
    "€", "euro", "euros" -> "EUR"
    "£", "pound", "pounds" -> "GBP"
    "dh", "dhs", "dirham", "dirhams" -> "AED"
    "riyal", "riyals" -> "SAR"
    "%", "percent" -> PERCENT
    else -> if (m.startsWith("روپ")) "PKR" else m.uppercase()
  }
}
