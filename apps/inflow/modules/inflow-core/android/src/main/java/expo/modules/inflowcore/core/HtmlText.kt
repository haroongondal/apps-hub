package expo.modules.inflowcore.core

object HtmlText {
  // Each search below resumes after the last match, so a hostile part (thousands of unclosed "<!--" or "<a") stays linear.
  private val OPEN = Regex("<!--|<(head|style|script)\\b", RegexOption.IGNORE_CASE)
  private val BREAKS = Regex("<br\\s*/?>|</(?:p|div|tr|td|th|li|h[1-6]|table)\\s*>", RegexOption.IGNORE_CASE)
  // A bare "<" in text ("a < b") is not a tag; tags start with a letter, "/" or "!". A tag never holds another "<".
  private val TAG = Regex("<[a-zA-Z/!][^<>]*>")
  private val ENTITY = Regex("&(nbsp|amp|lt|gt|quot|#\\d+|#[xX][0-9a-fA-F]+);")
  private val BLANKS = Regex("[ \\t]+")
  private val GAPS = Regex("\\n{3,}")

  fun toPlain(html: String): String {
    val flat = dropBlocks(html).replace(BREAKS, "\n").replace(TAG, " ")
    return decode(flat).replace('\u00A0', ' ').replace("\r\n", "\n").replace('\r', '\n')
      .lines().joinToString("\n") { it.replace(BLANKS, " ").trim() }
      .replace(GAPS, "\n\n").trim()
  }

  // Comments and head, style and script blocks become a space. An opener nothing closes is kept as text, as before.
  private fun dropBlocks(html: String): String {
    val out = StringBuilder(html.length)
    var from = 0
    val unclosed = HashSet<String>()
    var m = OPEN.find(html, 0)
    while (m != null) {
      val kind = m.groupValues[1].lowercase().ifEmpty { "--" }
      val end = if (kind in unclosed) -1 else closeOf(html, kind, m.range.last + 1)
      if (end < 0) {
        unclosed += kind
        m = OPEN.find(html, m.range.first + 1)
        continue
      }
      out.append(html, from, m.range.first).append(' ')
      from = end
      m = OPEN.find(html, end)
    }
    return out.append(html, from, html.length).toString()
  }

  // Index just past the closer of [kind] at or after [at], or -1.
  private fun closeOf(html: String, kind: String, at: Int): Int {
    if (kind == "--") return html.indexOf("-->", at).let { if (it < 0) -1 else it + 3 }
    var i = at
    while (true) {
      val c = html.indexOf("</$kind", i, ignoreCase = true)
      if (c < 0) return -1
      var j = c + 2 + kind.length
      while (j < html.length && html[j].isWhitespace()) j++
      if (j < html.length && html[j] == '>') return j + 1
      i = c + 1
    }
  }

  private fun decode(s: String): String = ENTITY.replace(s) { m ->
    when (val e = m.groupValues[1]) {
      "nbsp" -> " "
      "amp" -> "&"
      "lt" -> "<"
      "gt" -> ">"
      "quot" -> "\""
      else -> {
        val code = if (e[1] == 'x' || e[1] == 'X') e.substring(2).toIntOrNull(16) else e.substring(1).toIntOrNull()
        if (code != null && Character.isValidCodePoint(code)) String(Character.toChars(code)) else m.value
      }
    }
  }
}
