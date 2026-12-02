package expo.modules.inflowcore.core

/**
 * Arabic-Indic (U+0660..0669) and Urdu/Persian (U+06F0..06F9) digits folded to ASCII, one char for one, so
 * offsets do not move. The JVM reads `\d` as ASCII only, so without this "۴۸۲۹۱۳" is not a code and not an amount.
 * Separators (U+066B, U+066C) are left as they are.
 */
object Digits {
  fun ascii(text: String): String {
    if (text.none { it in '٠'..'٩' || it in '۰'..'۹' }) return text
    val out = CharArray(text.length)
    for (i in text.indices) {
      val c = text[i]
      out[i] = when (c) {
        in '٠'..'٩' -> '0' + (c - '٠')
        in '۰'..'۹' -> '0' + (c - '۰')
        else -> c
      }
    }
    return String(out)
  }
}
