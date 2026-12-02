package expo.modules.inflowcore.core

object OtpDetector {
  val EXEMPT_PKGS: Set<String> = setOf(
    "com.whatsapp",
    "com.whatsapp.w4b",
    "org.telegram.messenger",
    "org.thoughtcrime.securesms",
    "com.facebook.orca",
    "com.instagram.android",
  )

  private val IGNORE = setOf(RegexOption.IGNORE_CASE)
  private const val EDGE_BEFORE = "(?<![\\p{L}\\p{N}\\p{M}])"
  private const val EDGE_AFTER = "(?![\\p{L}\\p{N}\\p{M}])"

  private val KEYWORD = Regex(
    EDGE_BEFORE + "(?:otp|one-time|one time|verification|verify|code|pin|passcode|password|کوڈ)" + EDGE_AFTER,
    IGNORE,
  )

  // Not inside a longer digit run, a comma-grouped number (25,000) or a decimal (1,500.00).
  private val DIGIT_TOKEN = Regex("(?<!\\d)(?<!\\d[,.])\\d{4,8}(?!\\d)(?![,.]\\d)")

  private val AMOUNT = Regex(EDGE_BEFORE + "(?:PKR|Rs\\.?|USD)\\s?[\\d,]+(?:\\.\\d+)?", IGNORE)
  private val TRANSACTION_VERB = Regex(
    EDGE_BEFORE + "(?:credited|debited|charged|received|transferred|sent|paid|withdrawn)" + EDGE_AFTER,
    IGNORE,
  )

  // A code stated outright ("Your OTP is 4829", "482913 is your verification code") is a code even when the text also names an amount
  // and a money verb ("Rs. 500 will be debited. Your OTP is 4829"). A bare "PIN 0000" or "Ref code" next to a number is not enough.
  private const val TOKEN = "(?<!\\d)(?<!\\d[,.])\\d{4,8}(?!\\d)(?![,.]\\d)"
  private const val CODE_WORD = "(?:otp|one[- ]time\\s+(?:password|passcode|pin|code)|passcode|verification\\s+code|security\\s+code)"
  private val STATED = Regex(
    EDGE_BEFORE + CODE_WORD + "(?:\\s+code)?(?:\\s*(?:is|:|-|#|=))?\\s*" + TOKEN + "|" + TOKEN + "\\s+is\\s+(?:your\\s+)?" + CODE_WORD + EDGE_AFTER,
    IGNORE,
  )

  /** A code stated outright in a non-chat app's text ("OTP is 4829"), whatever else the text says. */
  fun statesCode(pkg: String, raw: String): Boolean = pkg !in EXEMPT_PKGS && STATED.containsMatchIn(Digits.ascii(raw))

  fun hasKeyword(text: String): Boolean = KEYWORD.containsMatchIn(text)

  // The only guard before AI and the Nexus shares: Urdu and Arabic digits are folded first, so "کوڈ ۴۸۲۹۱۳" is a code too.
  fun isOtp(pkg: String, raw: String): Boolean {
    if (pkg in EXEMPT_PKGS) return false
    val text = Digits.ascii(raw)
    if (!KEYWORD.containsMatchIn(text) || !DIGIT_TOKEN.containsMatchIn(text)) return false
    if (STATED.containsMatchIn(text)) return true
    val looksLikeTransaction = AMOUNT.containsMatchIn(text) && TRANSACTION_VERB.containsMatchIn(text)
    return !looksLikeTransaction
  }
}
