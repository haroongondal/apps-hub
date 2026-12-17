package expo.modules.inflowcore.core

/**
 * Every decimal digit (Character.isDigit: Arabic-Indic, Urdu/Persian, Devanagari, fullwidth and the rest) folded to ASCII,
 * one char for one, so offsets do not move. The JVM reads `\d` as ASCII only, so without this "۴۸۲۹۱۳" is not a code and
 * not an amount. Separators (U+066B, U+066C) are left as they are.
 */
object Digits {
  fun ascii(text: String): String {
    if (text.none(::foreign)) return text
    val out = CharArray(text.length)
    for (i in text.indices) {
      val c = text[i]
      out[i] = if (foreign(c)) '0' + Character.digit(c, 10) else c
    }
    return String(out)
  }

  /** A decimal digit that is not ASCII. */
  fun foreign(c: Char): Boolean = c > '9' && Character.isDigit(c) && Character.digit(c, 10) in 0..9
}
