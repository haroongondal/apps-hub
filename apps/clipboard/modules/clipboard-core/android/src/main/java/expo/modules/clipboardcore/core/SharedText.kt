package expo.modules.clipboardcore.core

/**
 * Text another app hands over through the selection menu (ACTION_PROCESS_TEXT). Any app can start that activity with any text,
 * so the text is capped and sorted into a kind here the same way a capture is, and nothing is saved until the owner taps Save or Pin.
 */
object SharedText {
  const val MAX_CHARS = 2000

  /** [text] is null for a hidden kind (a one-time code is never stored readable). [fingerprint] is of the capped text. */
  data class Prepared(val kind: ClipKind, val text: String?, val fingerprint: Int)

  /** Null when there is nothing worth saving: no text or only blanks. */
  fun prepare(raw: CharSequence?): Prepared? {
    val capped = cap(raw?.toString() ?: return null)
    if (capped.isBlank()) return null
    val kind = ClipKind.of(false, capped, null) ?: return null
    return Prepared(kind, if (kind.hidden) null else capped, capped.hashCode())
  }

  /** At most [MAX_CHARS] characters, never ending on half of a surrogate pair. */
  fun cap(text: String): String {
    if (text.length <= MAX_CHARS) return text
    val cut = if (Character.isHighSurrogate(text[MAX_CHARS - 1])) MAX_CHARS - 1 else MAX_CHARS
    return text.substring(0, cut)
  }

  /** What a tap on Save or Pin did. */
  enum class Outcome { SAVED, PINNED, ALREADY, NOTHING }

  /**
   * [added]: a new row was made. [pinned]: the row was pinned. [stored]: the same clip is already in Clipboard (the newest clip, so a second
   * row was not made); that is not a failure, so it does not say "Nothing was saved."
   */
  fun outcome(added: Boolean, pinned: Boolean, stored: Boolean): Outcome = when {
    pinned -> Outcome.PINNED
    added -> Outcome.SAVED
    stored -> Outcome.ALREADY
    else -> Outcome.NOTHING
  }

  fun toast(o: Outcome): String = when (o) {
    Outcome.SAVED -> "Saved to Clipboard."
    Outcome.PINNED -> "Pinned in Clipboard."
    Outcome.ALREADY -> "Already saved in Clipboard."
    Outcome.NOTHING -> "Nothing was saved."
  }

  const val CODE_NOTICE = "This looks like a one-time code, so Clipboard keeps no text for it and drops it after 10 minutes."

  /** What the sheet shows: the whole capped text that would be saved, never a shorter slice, so nothing can hide past a cut. A code shows no text. */
  fun preview(p: Prepared): String = if (p.kind.hidden) CODE_NOTICE else p.text.orEmpty()
}
