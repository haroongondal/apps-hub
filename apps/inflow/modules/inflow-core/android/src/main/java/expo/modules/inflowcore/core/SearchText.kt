package expo.modules.inflowcore.core

import java.text.Normalizer
import java.util.Locale

object SearchText {
  private const val MAX_TERMS = 8

  // Harakat U+064B-U+065F and U+0670, tatweel U+0640, soft hyphen U+00AD, ZWNJ U+200C, ZWJ U+200D.
  private val STRIPPED = Regex("[ً-ٰٟـ­‌‍]")
  // Heh forms and teh marbuta (U+0647, U+06BE, U+0629, U+06C3, U+06C2, U+06C0) to heh goal U+06C1.
  private val HEH = Regex("[هھةۃۂۀ]")
  // Arabic-Indic U+0660-U+0669 and Extended Arabic-Indic U+06F0-U+06F9 digits to ASCII.
  private val DIGITS = Regex("[٠-٩۰-۹]")

  /**
   * Mirrors packages/library-core/src/normalize.ts normalizeForSearch (owner, 2026-12-02): harakat, tatweel, soft hyphen and joiners
   * dropped; Arabic yeh and alef maksura to Urdu yeh; the heh forms and teh marbuta to heh goal; Arabic kaf to Urdu kaf; native
   * digits to ASCII; NFKC before and after. Folding folded text changes nothing, so saved search text can be folded again (SearchRefold).
   */
  fun fold(s: String): String =
    Normalizer.normalize(
      Normalizer.normalize(s, Normalizer.Form.NFKC)
        .replace(STRIPPED, "")
        .replace('ي', 'ی')
        .replace('ى', 'ی')
        .replace(HEH, "ہ")
        .replace('ك', 'ک')
        .replace(DIGITS) { ('0' + (it.value[0].code and 0xF)).toString() },
      Normalizer.Form.NFKC,
    )

  /** [fold], then lowercased: the text saved in items.search and the words searched for. */
  fun normalize(s: String): String = fold(s).lowercase(Locale.ROOT)

  /**
   * The single-character part of [fold] as (from, to) pairs, for SQL `replace` on text folded live (saved names, AI summaries); NFKC
   * and harakat are not done there.
   */
  val SQL_PAIRS: List<Pair<String, String>> =
    listOf("ي" to "ی", "ى" to "ی", "ك" to "ک", "ـ" to "", "­" to "") +
      "هھةۃۂۀ".map { it.toString() to "ہ" } +
      (0..9).flatMap { d -> listOf((0x0660 + d).toChar().toString() to "$d", (0x06F0 + d).toChar().toString() to "$d") }

  /** `x` lowercased (ASCII) and folded by [SQL_PAIRS] in SQL. The characters are constants, never user input. */
  fun sql(x: String): String = SQL_PAIRS.fold("lower($x)") { acc, (from, to) -> "replace($acc, '$from', '$to')" }

  fun likeTerms(query: String): List<String> =
    normalize(query)
      .split(Regex("\\s+"))
      .filter { it.isNotEmpty() }
      .take(MAX_TERMS)
      .map { "%" + it.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%" }
}
