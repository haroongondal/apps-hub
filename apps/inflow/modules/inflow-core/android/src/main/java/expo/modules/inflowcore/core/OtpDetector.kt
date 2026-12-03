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
  // A code word may touch the code ("code482913", "کوڈ۴۸۲۹۱۳"): only a letter or mark after it makes it part of a longer word.
  private const val WORD_END = "(?![\\p{L}\\p{M}])"

  // Arabic "code" (رمز, کود) and Urdu کوڈ with و, ال, بال, لل or ل before and ک or کم after, as Nexus reads them (Arabic kaf folded first).
  private const val LOCAL_CODE = "(?<![\\p{L}\\p{M}])\u0648?(?:\u0627\u0644|\u0628\u0627\u0644|\u0644\u0644|\u0644)?(?:\u06A9\u0648\u0688|\u06A9\u0648\u062F|\u0631\u0645\u0632)(?:\u06A9\u0645|\u06A9)?(?![\\p{L}\\p{M}])"

  private val KEYWORD = Regex(
    EDGE_BEFORE + "(?:otp|one-time|one time|verification|verify|code|pin|passcode|password|کوڈ|او\\s*ٹی\\s*پی)" + WORD_END + "|" + LOCAL_CODE,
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
  // Owner ruling (Wave 9): one space or dash between every digit ("4 8 2 9 1 3") counts too, only here, next to a code word.
  private const val TOKEN = "(?<!\\d)(?<!\\d[,.])(?:\\d{4,8}|\\d{2,4}[- ]\\d{2,4}|(?<!\\d[- ])\\d(?:[- ]\\d){3,7}(?![- ]\\d))(?!\\d)(?![,.]\\d)"
  private const val CODE_WORD = "(?:otp|one[- ]time\\s+(?:password|passcode|pin|code)|passcode|verification\\s+code|security\\s+code|او\\s*ٹی\\s*پی)"
  private const val ANY_CODE = "(?:$CODE_WORD|code|کوڈ)"
  // Within one sentence: a full stop only inside "Rs.", before a number or inside a word ("Daraz.pk"). Up to 120 characters (Wave 16): a
  // bank's OTP names the amount and the payee first ("Your OTP for Raast payment of Rs. 47,009.34 to JAYISHA NOOR (Meezan Bank) is 4829").
  private const val GAP = "(?:[^.!?\\n۔]|(?<=rs)\\.|\\.(?=\\s*\\d)|\\.(?=\\p{L})){1,120}?"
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
  fun statesCode(pkg: String, raw: String): Boolean = pkg !in EXEMPT_PKGS && STATED.containsMatchIn(fold(raw))

  fun hasKeyword(text: String): Boolean = KEYWORD.containsMatchIn(fold(text))

  private val INVISIBLE = Regex("\\p{Cf}+")
  private val SPACE = Regex("[\\p{Zs}\\t]+")
  private val DASH = Regex("[\\u2010-\\u2015\\u2212]")

  /** Digits folded, invisible marks dropped, any run of spaces one space, any dash a hyphen, Arabic kaf and yeh Urdu's: "482\u00A0913" and "482\u2011913" read as "482 913" and "482-913". */
  fun fold(raw: String): String =
    Digits.ascii(raw).replace(INVISIBLE, "").replace(SPACE, " ").replace(DASH, "-").replace('\u0643', '\u06A9').replace('\u064A', '\u06CC')

  // The only guard before AI and the Nexus shares: Urdu and Arabic digits are folded first, so "کوڈ ۴۸۲۹۱۳" is a code too.
  fun isOtp(pkg: String, raw: String): Boolean = pkg !in EXEMPT_PKGS && isCode(raw)

  /**
   * The rule without the chat-app exemption. A chat app's messages are never marked as codes (WhatsApp text is kept forever), but a
   * conversation the owner picked for Autopilot reaches the AI, so Ingest keeps a code there from the AI with this.
   */
  fun isCode(raw: String): Boolean {
    val text = fold(raw)
    if (STATED.containsMatchIn(text)) return true
    if (!KEYWORD.containsMatchIn(text) || !DIGIT_TOKEN.containsMatchIn(text)) return false
    val looksLikeTransaction = AMOUNT.containsMatchIn(text) && TRANSACTION_VERB.containsMatchIn(text)
    return !looksLikeTransaction
  }
}
