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
  // The text is shown, searched and sent to the AI: no control character but a line break or a tab (tabs then fold into spaces).
  private val CONTROL = Regex("[\\p{Cc}&&[^\\n\\t]]")
  // HTML reads &#128; to &#159; as Windows-1252, as old mail writes them (&#146; for ’, &#150; for –); the five unused ones stay controls.
  private const val CP1252 =
    "\u20AC\u0081\u201A\u0192\u201E\u2026\u2020\u2021\u02C6\u2030\u0160\u2039\u0152\u008D\u017D\u008F" +
      "\u0090\u2018\u2019\u201C\u201D\u2022\u2013\u2014\u02DC\u2122\u0161\u203A\u0153\u009D\u017E\u0178"

  fun toPlain(html: String): String {
    val flat = dropBlocks(html).replace(BREAKS, "\n").replace(TAG, " ")
    return decode(flat).replace('\u00A0', ' ').replace("\r\n", "\n").replace('\r', '\n').replace(CONTROL, "")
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
        // NUL and half a surrogate pair are no character: kept as text, like a number past Unicode.
        when {
          code == null || code == 0 || code in 0xD800..0xDFFF || !Character.isValidCodePoint(code) -> m.value
          code in 0x80..0x9F -> CP1252[code - 0x80].toString()
          else -> String(Character.toChars(code))
        }
      }
    }
  }
}
