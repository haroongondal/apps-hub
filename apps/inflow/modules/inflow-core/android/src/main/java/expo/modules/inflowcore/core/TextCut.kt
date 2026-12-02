package expo.modules.inflowcore.core

/**
 * Cuts text to at most [max] UTF-16 units without splitting a surrogate pair (an emoji, or a rare CJK or script letter): a lone half
 * shows as a broken character on a screen, in a share and in what the AI reads. Every cut of user or model text goes through here.
 */
object TextCut {
  fun take(s: String, max: Int): String = when {
    max <= 0 -> ""
    s.length <= max -> s
    else -> s.substring(0, if (s[max - 1].isHighSurrogate()) max - 1 else max)
  }
}
