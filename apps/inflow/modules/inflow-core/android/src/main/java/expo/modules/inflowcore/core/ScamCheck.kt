package expo.modules.inflowcore.core

/**
 * F23: the "Looks like a scam" chip on an SMS, from local rules only. No AI, no network, nothing stored: the check runs when a row is read.
 *
 * Pakistani banks and wallets text from short codes or registered sender names (PTA masking), and scams arrive from ordinary phone numbers.
 * So only a text from an ordinary phone number is checked; a short code or a name is never flagged, which keeps the brand's own texts
 * (JazzCash's offers from "JazzCash", with a link, money and "tonight only") quiet. A text is flagged when it
 *  - [Reason.BRAND]: names a bank or wallet and carries a link, or a number to call with a bank-like pretext (account, verify, prize, PIN …), or
 *  - [Reason.THREAT]: threatens a block or suspension, with urgency words (English or Roman Urdu), and carries a link, or
 *  - [Reason.PRIZE]: names government aid (BISP, its short code 8171, Benazir Income Support, the Ehsaas programme) or a prize (Jeeto Pakistan, a lucky draw, a lottery,
 *    "inaam nikla") in English, Roman Urdu or Urdu, and asks for something: a link, a number to call, a claim, a registration or a fee.
 *    BISP itself texts only from 8171, a short code, which is never checked.
 */
object ScamCheck {
  enum class Reason(val code: String) { BRAND("brand"), THREAT("threat"), PRIZE("prize") }

  enum class SenderKind { PHONE, SHORT_CODE, NAME, NONE }

  private val IGNORE = setOf(RegexOption.IGNORE_CASE)
  private const val B = "(?<![\\p{L}\\p{N}])"
  private const val E = "(?![\\p{L}\\p{N}])"
  private fun words(vararg w: String) = Regex(B + "(?:" + w.joinToString("|") + ")" + E, IGNORE)

  /** The brands a scam pretends to be. Spaced and joined spellings both count ("Easy Paisa", "Jazz Cash"). */
  val BRANDS: Regex = words(
    "bank\\s*alfalah", "alfalah", "bafl", "ubl", "united\\s+bank", "jazz\\s*cash", "easy\\s*paisa", "meezan(?:\\s+bank)?", "hbl", "habib\\s+bank",
    "naya\\s*pay", "sada\\s*pay", "mcb", "u\\s*paisa", "bank\\s+al\\s+habib", "allied\\s+bank",
  )

  // A web address: a scheme, www., or a bare domain with a common ending ("bit.ly/x", "verify-ubl.xyz").
  private val LINK = Regex(
    "(?:https?://|www\\.)\\S+|" + B + "[a-z0-9][a-z0-9-]*(?:\\.[a-z0-9-]+)*\\.(?:com|pk|net|org|info|xyz|top|site|online|link|click|live|shop|app|io|me|co|ly|biz|cc|tk|ml|ga|cf|gq|icu|vip|win|buzz)" + E + "(?:/\\S*)?",
    IGNORE,
  )

  // A Pakistani mobile number, or any longer number right after a word that asks to call or message it.
  private val MOBILE = Regex("(?<!\\d)(?:\\+92|0092|92|0)[\\s-]?3\\d{2}[\\s-]?\\d{7}(?!\\d)")
  private val CALL_NUMBER = Regex(B + "(?:call|contact|dial|whatsapp|rabta|raabta|phone|helpline)" + E + "[^\\d\\n]{0,20}\\+?\\d[\\d\\s-]{5,}\\d", IGNORE)

  // What a fake bank text asks about. A friend's "sent you 500 on JazzCash, call me on 0300…" has none of these.
  private val PRETEXT = words(
    "account", "a/c", "acc", "verify", "verification", "update", "kyc", "cnic", "id\\s*card", "pin", "otp", "code", "password",
    "prize", "reward", "inaam", "inam", "gift", "winner", "jeet\\w*", "lucky", "bonus", "claim", "block\\w*", "suspend\\w*", "band", "bund",
  )

  private val THREAT = Regex(
    B + "(?:" + listOf(
      "(?:account|a/c|acc|wallet|sim|number|card|khata)\\s+(?:\\w+\\s+){0,3}(?:block\\w*|suspend\\w*|deactivat\\w*|clos\\w*|band|bund|freez\\w*|frozen|khatam)",
      "(?:block\\w*|suspend\\w*|deactivat\\w*|band|bund|freez\\w*)\\s+(?:\\w+\\s+){0,2}(?:ho|kar|kiya)\\s+(?:ja(?:ye|e|y)?\\w*|diya|di)",
      "(?:will\\s+be|has\\s+been|is\\s+being|have\\s+been)\\s+(?:temporarily\\s+|permanently\\s+)?(?:block\\w*|suspend\\w*|deactivat\\w*|clos\\w*|frozen)",
      "(?:cnic|id\\s*card|shanakhti\\s+card|biometric|kyc)\\s+(?:\\w+\\s+){0,3}(?:expir\\w*|khatam|update\\s+required|ghair\\s+mo'?assar)",
    ).joinToString("|") + ")" + E,
    IGNORE,
  )

  private val URGENT = words(
    "foran", "fauran", "fori", "fouri", "abhi", "jaldi", "warna", "immediately", "urgent\\w*", "now", "today", "tonight", "asap",
    "within\\s+\\d+\\s+(?:hours?|hrs?|minutes?|mins?|days?)", "\\d+\\s+(?:ghante|ghanton|gantay)", "last\\s+(?:chance|warning|reminder)",
    "verify", "click", "tap", "update", "re-?activate", "avoid",
  )

  /** Aid that scams pretend to pay out. Urdu spellings in Urdu script, spaced or joined. */
  val AID: Regex = words(
    // A bare "Benazir" is a person's name, so only the programme's name counts.
    "bisp", "8171", "be\\s*nazir\\s+income(?:\\s+support)?", "ehsaas\\s+(?:program\\w*|kafalat|rashan)", "ehsas\\s+(?:program\\w*|kafalat|rashan)", "kafalat",
    // "احساس" and "ehsaas" alone mean "feeling", so only the programme's name counts.
    "بی\\s*آئی\\s*ایس\\s*پی", "بینظیر\\s*انکم", "بے\\s*نظیر\\s*انکم", "احساس\\s*(?:پروگرام|کفالت|راشن)", "کفالت",
  )

  /** Prizes that scams pretend to give. */
  val PRIZE: Regex = words(
    // "Inam" and "Inaam" are names too: only "the prize came out" counts.
    "jeeto\\s+pakistan", "lucky\\s+(?:draw|winner)", "lottery", "ina+m\\s+(?:\\w+\\s+)?nikl\\w*", "you\\s+(?:have\\s+)?won",
    "جیتو\\s*پاکستان", "انعام\\s+نکل\\S*", "لاٹری", "قرعہ\\s*اندازی",
  )

  // What the scam asks for besides a link or a number: to claim, to register or to pay a fee first.
  private val ASK = words(
    "claim", "fee", "fees", "charges", "registration", "register",
    "رجسٹریشن", "فیس", "کلیم",
  )

  fun senderKind(sender: String?): SenderKind {
    val s = Digits.ascii(sender.orEmpty()).replace(Regex("[\\s().-]"), "")
    if (s.isEmpty()) return SenderKind.NONE
    val digits = s.removePrefix("+")
    if (digits.isNotEmpty() && digits.all { it in '0'..'9' }) return if (digits.length >= 7) SenderKind.PHONE else SenderKind.SHORT_CODE
    return SenderKind.NAME
  }

  fun hasLink(text: String): Boolean = LINK.containsMatchIn(text)

  fun hasNumberToCall(text: String): Boolean = MOBILE.containsMatchIn(text) || CALL_NUMBER.containsMatchIn(text)

  /** Null for anything that is not an SMS, or not from an ordinary phone number, or that no rule matches. */
  fun check(sms: Boolean, sender: String?, raw: String): Reason? {
    if (!sms || senderKind(sender) != SenderKind.PHONE) return null
    val text = Digits.ascii(raw)
    val link = hasLink(text)
    if (BRANDS.containsMatchIn(text) && (link || (hasNumberToCall(text) && PRETEXT.containsMatchIn(text)))) return Reason.BRAND
    if (link && THREAT.containsMatchIn(text) && URGENT.containsMatchIn(text)) return Reason.THREAT
    if ((AID.containsMatchIn(text) || PRIZE.containsMatchIn(text)) && (link || hasNumberToCall(text) || ASK.containsMatchIn(text))) return Reason.PRIZE
    return null
  }
}
