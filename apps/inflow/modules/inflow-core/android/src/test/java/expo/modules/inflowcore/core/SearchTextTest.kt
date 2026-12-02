package expo.modules.inflowcore.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class SearchTextTest {
  @Test fun foldsHarakatAndYehKaf() {
    assertEquals(SearchText.normalize("كِتابي"), SearchText.normalize("کتابی"))
  }

  @Test fun lowercasesLatin() {
    assertEquals("bank alfalah", SearchText.normalize("Bank ALFALAH"))
  }

  @Test fun stripsTatweelAndJoiners() {
    assertEquals("پاکستان", SearchText.normalize("پـاک\u200Cستا\u200Dن"))
  }

  @Test fun likeTermsEscapesWildcards() {
    assertEquals(
      listOf("%50\\%%", "%off\\_now%", "%\\\\x%"),
      SearchText.likeTerms("50% off_now \\x"),
    )
  }

  @Test fun likeTermsCapsAtEight() {
    val terms = SearchText.likeTerms("a b c d e f g h i j")
    assertEquals(8, terms.size)
    assertEquals("%a%", terms.first())
    assertEquals("%h%", terms.last())
  }

  @Test fun likeTermsDropsBlanksAndNormalises() {
    assertTrue(SearchText.likeTerms("   \t ").isEmpty())
    assertEquals(listOf("%bank%", "%alfalah%"), SearchText.likeTerms("  Bank \n ALFALAH  "))
  }

  // The fold vectors of apps/clipboard/src/__tests__/search-vectors.json as w14/nexus left them (5ed70452), the shared cases for
  // normalize.ts and ClipSearch.fold. Copied: that file on this branch still holds the older fold, so it cannot be read from here.
  private val vectors = listOf(
    "\u0643\u0650\u062A\u0627\u0628\u064A" to "\u06A9\u062A\u0627\u0628\u06CC",
    "\u06A9\u062A\u0627\u0628\u06CC" to "\u06A9\u062A\u0627\u0628\u06CC",
    "\u067E\u0640\u0627\u06A9\u200C\u0633\u062A\u0627\u200D\u0646" to "\u067E\u0627\u06A9\u0633\u062A\u0627\u0646",
    "\u067E\u0627\u06A9\u0633\u062A\u0627\u0646" to "\u067E\u0627\u06A9\u0633\u062A\u0627\u0646",
    "\u0627\u0631\u062F\u0648" to "\u0627\u0631\u062F\u0648",
    "\u0639\u0631\u0628\u064A" to "\u0639\u0631\u0628\u06CC",
    "\u0643" to "\u06A9",
    "\u064A" to "\u06CC",
    "\u06CC" to "\u06CC",
    "\u06A9" to "\u06A9",
    "\u0645\u064F\u062D\u064E\u0645\u064E\u0651\u062F" to "\u0645\u062D\u0645\u062F",
    "\u0645\u062D\u0645\u062F" to "\u0645\u062D\u0645\u062F",
    "\u0633\u0644\u0627\u0645\u0670" to "\u0633\u0644\u0627\u0645",
    "Bank ALFALAH" to "Bank ALFALAH",
    "\uFF26\uFF55\uFF4C\uFF4C\uFF57\uFF49\uFF44\uFF54\uFF48 \uFF11\uFF12\uFF13" to "Fullwidth 123",
    "\uFEFB" to "\u0644\u0627",
    "\uFEDB\uFEF1" to "\u06A9\u06CC",
    "\uFDF2" to "\u0627\u0644\u0644\u06C1",
    "IBAN PK36 SCBL" to "IBAN PK36 SCBL",
    "e\u0301" to "\u00E9",
    "" to "",
    "\u06BE\u06D2" to "\u06C1\u06D2",
    "\u0647\u0670\u0630\u0627" to "\u06C1\u0630\u0627",
    "\u0645\u062F\u0631\u0633\u0629" to "\u0645\u062F\u0631\u0633\u06C1",
    "\u0645\u062F\u0631\u0633\u06C1" to "\u0645\u062F\u0631\u0633\u06C1",
    "\u0628\u06BE\u0627\u0626\u06CC" to "\u0628\u06C1\u0627\u0626\u06CC",
    "\u0639\u0644\u0649" to "\u0639\u0644\u06CC",
    "\u06BE" to "\u06C1",
    "\u06C3" to "\u06C1",
    "\u06F2\u06F0\u06F2\u06F5" to "2025",
    "\u0662\u0660\u0662\u0665" to "2025",
    "park\u00ADing" to "parking",
    "\u062E\u0627\u0646\u06C2" to "\u062E\u0627\u0646\u06C1",
  )

  @Test fun foldsLikeNormalizeTsOnTheSharedVectors() {
    for ((input, out) in vectors) assertEquals(input, out, SearchText.fold(input))
  }

  @Test fun foldingTwiceChangesNothingSoSavedSearchTextCanBeFoldedAgain() {
    for ((input, _) in vectors) {
      assertEquals(input, SearchText.normalize(input), SearchText.normalize(SearchText.normalize(input)))
      assertEquals(input, SearchText.normalize(input), SearchText.normalize(oldNormalize(input)))
    }
  }

  @Test fun hehYehDigitsAndTheSoftHyphenMatchEitherWay() {
    assertEquals(SearchText.normalize("\u0645\u062F\u0631\u0633\u0629"), SearchText.normalize("\u0645\u062F\u0631\u0633\u06C1"))
    assertEquals(SearchText.normalize("\u0639\u0644\u0649"), SearchText.normalize("\u0639\u0644\u06CC"))
    assertEquals(SearchText.likeTerms("2231"), SearchText.likeTerms("\u06F2\u06F2\u06F3\u06F1"))
    assertEquals(listOf("%parking%"), SearchText.likeTerms("Park\u00ADing"))
  }

  // Saved names and AI summaries are folded in SQL: each one-character pair must agree with fold().
  @Test fun theSqlPairsAreTheFoldsOneCharacterRules() {
    for ((from, to) in SearchText.SQL_PAIRS) assertEquals(from, to, SearchText.fold(from))
    assertEquals(20, SearchText.SQL_PAIRS.count { it.second.length == 1 && it.second[0].isDigit() })
  }

  // The fold before 2026-12-02, which the saved search text of older items was built with.
  private fun oldNormalize(s: String): String =
    java.text.Normalizer.normalize(s, java.text.Normalizer.Form.NFKC).replace(Regex("[\u064B-\u065F\u0670\u0640\u200C\u200D]"), "")
      .replace('\u064A', '\u06CC').replace('\u0643', '\u06A9').lowercase(java.util.Locale.ROOT)
}
