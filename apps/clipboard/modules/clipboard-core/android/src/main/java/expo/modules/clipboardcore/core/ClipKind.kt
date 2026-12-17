package expo.modules.clipboardcore.core

enum class ClipKind(val id: String) {
  TEXT("text"), SECRET("secret"), CODE("code"), IMAGE("image"), FILE("file");

  // Never stored readable; sealing them comes in Phase 3 (DESIGN.md §5).
  val hidden: Boolean get() = this == SECRET || this == CODE

  companion object {
    // Any script's digits (Urdu, Arabic, full-width), and around them any space, no-break space or invisible mark (direction marks, isolates,
    // zero-width space, BOM): an RTL message or a code shown in Urdu digits is still only a code.
    private val CODE_TEXT = Regex("""^[\s\p{Z}\p{Cf}]*\p{Nd}{4,8}[\s\p{Z}\p{Cf}]*$""")

    // Owner ruling 2026-12-02, as Inflow: a code alone split once by a space or dash ("482 913", "482-913"), or in three groups of two or
    // three digits split by spaces ("48 21 93"), 4 to 8 digits in all. Three groups split by dashes are left as text: they read as dates.
    // Between groups: any space (no-break, narrow, thin) or invisible mark (RLM, LRM), with at most one hyphen, dash or minus among them.
    // Possessive runs, so a long clip of spaces cannot make the match slow.
    private const val GAP = """[\p{Zs}\p{Cf}]*+(?:[\-\u2010-\u2015\u2212][\p{Zs}\p{Cf}]*+)?"""
    private const val SPACES = """[\p{Zs}\p{Cf}]++"""
    private val GROUPED_CODE = Regex(
      """^[\s\p{Z}\p{Cf}]*+(?:\p{Nd}{2,4}$GAP\p{Nd}{2,4}|\p{Nd}{2,3}$SPACES\p{Nd}{2,3}$SPACES\p{Nd}{2,3})[\s\p{Z}\p{Cf}]*+$""",
    )

    // Digits are counted by code point: a mathematical bold digit is two UTF-16 chars.
    private fun isCode(text: String): Boolean =
      CODE_TEXT.matches(text) || (GROUPED_CODE.matches(text) && text.codePoints().filter(Character::isDigit).count() in 4L..8L)

    /** The kind a stored row counts as: a text row that is only a code (saved by an older build) is a code. */
    fun effective(kind: String, text: String?): String =
      if (kind == TEXT.id && text != null && of(false, text, null) == CODE) CODE.id else kind

    fun of(sensitive: Boolean, text: String?, uriMime: String?): ClipKind? = when {
      sensitive -> SECRET
      text != null && isCode(text) -> CODE
      text != null -> TEXT
      uriMime == null -> null
      uriMime.startsWith("image/") -> IMAGE
      else -> FILE
    }
  }
}
