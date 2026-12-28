package expo.modules.clipboardcore.core

import java.text.Normalizer
import java.util.Locale

/**
 * Search over saved text clips. No Android here, so a JVM test runs it.
 * [fold] mirrors packages/library-core/src/normalize.ts and is held to the shared vectors in src/__tests__/search-vectors.json
 * (a TS test checks the same file against normalize.ts). Matching lowercases on top, like Inflow's SearchText.
 */
object ClipSearch {
  const val MAX_TERMS = 8
  const val MAX_QUERY_CHARS = 200
  const val MAX_PAGE = 200

  // Harakat U+064B-U+065F and U+0670, tatweel U+0640, soft hyphen U+00AD, ZWNJ U+200C, ZWJ U+200D.
  private val STRIPPED = Regex("[\u064B-\u065F\u0670\u0640\u00AD\u200C\u200D]")
  // Heh forms and teh marbuta (U+0647, U+06BE, U+0629, U+06C3, U+06C2, U+06C0) to heh goal U+06C1.
  private val HEH = Regex("[\u0647\u06BE\u0629\u06C3\u06C2\u06C0]")
  // Arabic-Indic U+0660-U+0669 and Extended Arabic-Indic U+06F0-U+06F9 digits to ASCII.
  private val DIGITS = Regex("[\u0660-\u0669\u06F0-\u06F9]")

  // NFKC again at the end, as normalize.ts does: a joiner taken out from between a letter and its mark lets them compose.
  fun fold(s: String): String =
    Normalizer.normalize(
      Normalizer.normalize(s, Normalizer.Form.NFKC)
        .replace(STRIPPED, "")
        .replace('\u064A', '\u06CC') // Arabic yeh to Urdu yeh
        .replace('\u0649', '\u06CC') // alef maksura to Urdu yeh
        .replace(HEH, "\u06C1")
        .replace('\u0643', '\u06A9') // Arabic kaf to Persian/Urdu kaf
        .replace(DIGITS) { ('0' + (it.value[0].code and 0xF)).toString() },
      Normalizer.Form.NFKC,
    )

  fun normalize(s: String): String = fold(s).lowercase(Locale.ROOT)

  /** The words of a query, folded; at most [MAX_TERMS]. A blank query has none. */
  fun terms(query: String): List<String> =
    normalize(query.take(MAX_QUERY_CHARS))
      .split(Regex("\\s+"))
      .filter { it.isNotEmpty() }
      .take(MAX_TERMS)

  /** True when every term is somewhere in the folded text. No terms match nothing. */
  fun matches(text: String?, terms: List<String>): Boolean {
    if (text == null || terms.isEmpty()) return false
    val folded = normalize(text)
    return terms.all { folded.contains(it) }
  }

  /** What a row is searched in: a saved text's name and text, or a clip's text. */
  fun searched(label: String?, text: String?): String? = if (label == null) text else "$label\n$text"

  fun clampLimit(limit: Int): Int = limit.coerceIn(1, MAX_PAGE)

  /** One page of the rows that match, in the order given. */
  fun <T> page(rows: Sequence<T>, textOf: (T) -> String?, query: String, limit: Int, offset: Int): List<T> {
    val words = terms(query)
    if (words.isEmpty()) return emptyList()
    return rows.filter { matches(textOf(it), words) }.drop(offset.coerceAtLeast(0)).take(clampLimit(limit)).toList()
  }
}
