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
    EDGE_BEFORE + "(?:otp|one-time|one time|verification|verify|code|pin|passcode|password|کوڈ|او\\s*ٹی\\s*پی)" + EDGE_AFTER,
    IGNORE,
  )

  // Not inside a longer digit run, a comma-grouped number (25,000) or a decimal (1,500.00).
  private val DIGIT_TOKEN = Regex("(?<!\\d)(?<!\\d[,.])\\d{4,8}(?!\\d)(?![,.]\\d)")

  private val AMOUNT = Regex(EDGE_BEFORE + "(?:PKR|Rs\\.?|USD)\\s?[\\d,]+(?:\\.\\d+)?", IGNORE)
  private val TRANSACTION_VERB = Regex(
    EDGE_BEFORE + "(?:credited|debited|charged|received|transferred|sent|paid|withdrawn)" + EDGE_AFTER,
    IGNORE,
  )

  // A code stated outright is a code even when the text also names an amount and a money verb ("Rs. 500 will be debited. Your OTP is 4829").
  // Stated: a code word with the code right after it ("OTP: 482-913"), or a few words later before "is", "hai", "ہے" or a colon in the same
  // sentence ("Your OTP for Rs. 5,000 sent to Ali is 482913"), "code 4829 hai", or the code before "is your" or "aapka" and the code word.
  // A bare "PIN 0000", "Ref code 482913" or "Never share your OTP. Tx ID: 4829" is not enough. The code may be split once by a dash or a space.
  private const val TOKEN = "(?<!\\d)(?<!\\d[,.])(?:\\d{4,8}|\\d{2,4}[- ]\\d{2,4})(?!\\d)(?![,.]\\d)"
  private const val CODE_WORD = "(?:otp|one[- ]time\\s+(?:password|passcode|pin|code)|passcode|verification\\s+code|security\\s+code|او\\s*ٹی\\s*پی)"
  private const val ANY_CODE = "(?:$CODE_WORD|code|کوڈ)"
  // Within one sentence: a full stop only inside "Rs." or before a number.
  private const val GAP = "(?:[^.!?\\n۔]|(?<=rs)\\.|\\.(?=\\s*\\d)){1,40}?"
  private const val IS = "(?:\\bis\\b|\\bhai\\b|ہے|:)"
  private const val YOUR = "(?:your|aap\\s*ka|apka|aapka|آپ\\s*کا)"
  private val STATED = Regex(
    listOf(
      EDGE_BEFORE + CODE_WORD + "(?:\\s+code)?(?:\\s*(?:is|hai|ہے|:|-|#|=))?\\s*" + TOKEN,
      EDGE_BEFORE + CODE_WORD + GAP + IS + "\\s*" + TOKEN,
      EDGE_BEFORE + "(?:code|کوڈ)(?:\\s*(?:is|hai|ہے|:))?\\s*" + TOKEN + "\\s*(?:hai|ہے)" + EDGE_AFTER,
      EDGE_BEFORE + "(?:code|کوڈ)\\s+(?:is|hai|ہے)\\s*:?\\s*" + TOKEN,
      TOKEN + "\\s+(?:is\\s+)?" + YOUR + "\\s+" + ANY_CODE + EDGE_AFTER,
    ).joinToString("|"),
    IGNORE,
  )

  /** A code stated outright in a non-chat app's text ("OTP is 4829"), whatever else the text says. */
  fun statesCode(pkg: String, raw: String): Boolean = pkg !in EXEMPT_PKGS && STATED.containsMatchIn(Digits.ascii(raw))

  fun hasKeyword(text: String): Boolean = KEYWORD.containsMatchIn(text)

  // The only guard before AI and the Nexus shares: Urdu and Arabic digits are folded first, so "کوڈ ۴۸۲۹۱۳" is a code too.
  fun isOtp(pkg: String, raw: String): Boolean {
    if (pkg in EXEMPT_PKGS) return false
    val text = Digits.ascii(raw)
    if (STATED.containsMatchIn(text)) return true
    if (!KEYWORD.containsMatchIn(text) || !DIGIT_TOKEN.containsMatchIn(text)) return false
    val looksLikeTransaction = AMOUNT.containsMatchIn(text) && TRANSACTION_VERB.containsMatchIn(text)
    return !looksLikeTransaction
  }
}
