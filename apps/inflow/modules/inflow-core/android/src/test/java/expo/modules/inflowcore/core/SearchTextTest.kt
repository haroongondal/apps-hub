package expo.modules.inflowcore.core

import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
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

  // The fold vectors shared with normalize.ts (Nexus) and ClipSearch.fold (Clipboard): apps/clipboard/src/__tests__/search-vectors.json,
  // passed in by build.gradle as the search.vectors system property. "fold" holds {in, out}; Latin is NFKC-folded only (fold, not normalize).
  private val vectors: List<Pair<String, String>> = run {
    val path = System.getProperty("search.vectors")
    assertTrue("search.vectors is not set (see build.gradle)", path != null)
    val f = java.io.File(path!!)
    assertTrue("vectors not found at $path", f.isFile)
    kotlinx.serialization.json.Json.parseToJsonElement(f.readText()).jsonObject.getValue("fold").jsonArray.map {
      val o = it.jsonObject
      o.getValue("in").jsonPrimitive.content to o.getValue("out").jsonPrimitive.content
    }
  }

  private val matchVectors: List<Triple<String, String, Boolean>> = run {
    kotlinx.serialization.json.Json.parseToJsonElement(java.io.File(System.getProperty("search.vectors")!!).readText()).jsonObject.getValue("match").jsonArray.map {
      val o = it.jsonObject
      Triple(o.getValue("clip").jsonPrimitive.content, o.getValue("query").jsonPrimitive.content, o.getValue("hit").jsonPrimitive.content.toBoolean())
    }
  }

  @Test fun theSharedVectorsAreRead() {
    assertTrue("only ${vectors.size} vectors", vectors.size >= 30)
    assertTrue("only ${matchVectors.size} match vectors", matchVectors.size >= 10)
  }

  // The match vectors through Inflow's own path: the saved text is normalize(text) and every likeTerms pattern must be in it. A blank
  // query gives no terms here (Inflow then does not filter at all), where Clipboard shows nothing: only that case differs.
  @Test fun matchesLikeClipboardOnTheSharedVectors() {
    for ((clip, query, hit) in matchVectors) {
      val terms = SearchText.likeTerms(query).map { it.removePrefix("%").removeSuffix("%").replace(Regex("\\\\(.)"), "$1") }
      if (terms.isEmpty()) { assertTrue(query, query.isBlank()); continue }
      val saved = SearchText.normalize(clip)
      assertEquals("$clip / $query", hit, terms.all { saved.contains(it) })
    }
  }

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
