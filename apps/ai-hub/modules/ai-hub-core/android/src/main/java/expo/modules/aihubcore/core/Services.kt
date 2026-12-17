package expo.modules.aihubcore.core

enum class Service(val label: String, val baseUrl: String) {
  GROQ("Groq", "https://api.groq.com/openai/v1/"),
  GEMINI("Gemini", "https://generativelanguage.googleapis.com/v1beta/openai/"),
}

// A key rides in the Authorization header, which takes visible ASCII only (OkHttp throws on anything else, before the next key is
// tried), so a pasted key carrying a zero-width space, a line break or a non-Latin digit names no service and is never used.
private val KEY_CHARS = Regex("[\\x21-\\x7E]+")

fun serviceOf(key: String): Service? = when {
  !KEY_CHARS.matches(key) -> null
  key.startsWith("gsk_") -> Service.GROQ
  key.startsWith("AIza") || key.startsWith("AQ.") -> Service.GEMINI
  else -> null
}

// What anyone outside the hub may see of a key: its service and last four characters.
fun labelOf(key: String): String = "${serviceOf(key)?.label ?: "Unknown"} key ending ${key.takeLast(4)}"
