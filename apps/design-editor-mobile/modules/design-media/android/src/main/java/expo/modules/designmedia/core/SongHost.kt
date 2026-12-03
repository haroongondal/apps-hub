package expo.modules.designmedia.core

// The one place a song preview may stream from: Freesound itself (freesound.org or a host under it, over https), the
// same rule media-core's songs.ts applies before Add downloads a preview. Anything else is refused before any network.
object SongHost {
  private val FREESOUND = Regex("^https://([a-z0-9-]+\\.)*freesound\\.org/", RegexOption.IGNORE_CASE)

  fun allowed(url: String?): Boolean = url != null && url.length <= 2000 && FREESOUND.containsMatchIn(url)

  // A clipboard read for the key field: plain text only, and only when it is short enough to be a key (the JS side
  // then checks it is letters and digits). Longer text is not returned at all.
  const val PASTE_MAX = 200

  fun pasteText(text: CharSequence?): String? = text?.toString()?.takeIf { it.isNotBlank() && it.length <= PASTE_MAX }
}
