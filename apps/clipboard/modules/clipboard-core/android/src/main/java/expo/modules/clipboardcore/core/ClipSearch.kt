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

  // Harakat U+064B-U+065F and U+0670, tatweel U+0640, ZWNJ U+200C, ZWJ U+200D.
  private val STRIPPED = Regex("[ً-ٰٟـ‌‍]")

  fun fold(s: String): String =
    Normalizer.normalize(s, Normalizer.Form.NFKC)
      .replace(STRIPPED, "")
      .replace('ي', 'ی') // Arabic yeh to Persian/Urdu yeh
      .replace('ك', 'ک') // Arabic kaf to Persian/Urdu kaf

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

  fun clampLimit(limit: Int): Int = limit.coerceIn(1, MAX_PAGE)

  /** One page of the rows that match, in the order given. */
  fun <T> page(rows: Sequence<T>, textOf: (T) -> String?, query: String, limit: Int, offset: Int): List<T> {
    val words = terms(query)
    if (words.isEmpty()) return emptyList()
    return rows.filter { matches(textOf(it), words) }.drop(offset.coerceAtLeast(0)).take(clampLimit(limit)).toList()
  }
}
