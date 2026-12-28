package expo.modules.clipboardcore.core

/** What saving a text with a name did; [id] is what the app gets. Anything but [SAVED] changed nothing. */
enum class SavedText(val id: String) {
  SAVED("saved"),
  NO_NAME("no_name"),
  NO_TEXT("no_text"),
  TOO_LONG("too_long"),
  CODE("code"),
  FAILED("failed");

  companion object {
    /** [SAVED] when the two may be stored. A text that is too long is refused, not cut: a paste would miss its end without a word. */
    fun check(name: String, text: String): SavedText = when {
      name.isBlank() -> NO_NAME
      text.isBlank() -> NO_TEXT
      text.length > SharedText.MAX_CHARS -> TOO_LONG
      ClipKind.of(false, text, null) != ClipKind.TEXT -> CODE
      else -> SAVED
    }
  }
}
