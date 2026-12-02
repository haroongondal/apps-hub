package expo.modules.designmedia.core

// A design file (.json) another app shares or opens with Design Editor. The rules here are pure; android/DesignIntake.kt
// copies the one file into the app's own folder and the editor opens it only after the owner taps Open.

const val DESIGN_MAX_BYTES = 30L * 1024 * 1024 // the page refuses exports over 30 MB too, because the bridge stalls near 40
const val DESIGN_MIME = "application/json"
private const val ACTION_SEND = "android.intent.action.SEND"
private const val ACTION_VIEW = "android.intent.action.VIEW"

// SEND carries the file in EXTRA_STREAM, VIEW in its data; anything else, or another type, is not a design.
fun isDesignIntent(action: String?, type: String?): Boolean =
  (action == ACTION_SEND || action == ACTION_VIEW) && type?.substringBefore(';')?.trim()?.lowercase() == DESIGN_MIME

// The one address to read, or null: content:// only, plain host letters, and never one of this app's own providers.
fun designSource(action: String?, data: String?, stream: String?, isOwn: (String) -> Boolean): String? {
  val uri = when (action) {
    ACTION_VIEW -> data
    ACTION_SEND -> stream
    else -> null
  } ?: return null
  val authority = contentAuthority(uri) ?: return null
  return uri.takeUnless { isOwn(authority) }
}

// A design is a JSON object: the first byte after an optional UTF-8 byte order mark and white space is "{".
fun looksLikeDesign(head: List<Int>): Boolean {
  val bytes = if (head.take(3) == listOf(0xEF, 0xBB, 0xBF)) head.drop(3) else head
  return bytes.firstOrNull { it != 0x20 && it != 0x09 && it != 0x0A && it != 0x0D } == '{'.code
}

// Only the newest shared design waits; an older copy is replaced, so copies never pile up.
fun designCopyName(now: Long): String = "$now.json"
