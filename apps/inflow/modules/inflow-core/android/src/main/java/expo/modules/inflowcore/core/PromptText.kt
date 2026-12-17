package expo.modules.inflowcore.core

/**
 * Text from other people as the model gets it: format characters no screen draws go (tag characters U+E0000-U+E007F can spell a
 * whole instruction the owner never sees in Inflow; direction marks make text read differently). ZWNJ and ZWJ stay, for Urdu and emoji.
 * Only the prompt is cleaned: stored items, search and the amount check (R27) keep the text as it came.
 */
object PromptText {
  fun drawn(s: String): String {
    if (s.none { Character.getType(it) == Character.FORMAT.toInt() || it.isSurrogate() }) return s
    val out = StringBuilder(s.length)
    s.codePoints().forEach { cp -> if (cp == 0x200C || cp == 0x200D || Character.getType(cp) != Character.FORMAT.toInt()) out.appendCodePoint(cp) }
    return out.toString()
  }
}
