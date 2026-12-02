package expo.modules.clipboardcore.core

enum class ClipKind(val id: String) {
  TEXT("text"), SECRET("secret"), CODE("code"), IMAGE("image"), FILE("file");

  // Never stored readable; sealing them comes in Phase 3 (DESIGN.md §5).
  val hidden: Boolean get() = this == SECRET || this == CODE

  companion object {
    // Any script's digits (Urdu, Arabic, full-width), and around them any space, no-break space or invisible mark (direction marks, isolates,
    // zero-width space, BOM): an RTL message or a code shown in Urdu digits is still only a code.
    private val CODE_TEXT = Regex("""^[\s\p{Z}\p{Cf}]*\p{Nd}{4,8}[\s\p{Z}\p{Cf}]*$""")

    fun of(sensitive: Boolean, text: String?, uriMime: String?): ClipKind? = when {
      sensitive -> SECRET
      text != null && CODE_TEXT.matches(text) -> CODE
      text != null -> TEXT
      uriMime == null -> null
      uriMime.startsWith("image/") -> IMAGE
      else -> FILE
    }
  }
}
