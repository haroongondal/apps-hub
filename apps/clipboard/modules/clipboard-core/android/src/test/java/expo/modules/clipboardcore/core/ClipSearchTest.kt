package expo.modules.clipboardcore.core

import java.io.File
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ClipSearchTest {
  private val vectors = run {
    val f = File("../../../src/__tests__/search-vectors.json")
    assertTrue("vectors not found from ${File(".").absoluteFile}", f.isFile)
    Json.parseToJsonElement(f.readText()).jsonObject
  }

  @Test fun `fold agrees with every shared vector from normalize ts`() {
    val cases = vectors.getValue("fold").jsonArray
    assertTrue(cases.size >= 20)
    for (c in cases) {
      val o = c.jsonObject
      val input = o.getValue("in").jsonPrimitive.content
      assertEquals(input, o.getValue("out").jsonPrimitive.content, ClipSearch.fold(input))
    }
  }

  @Test fun `every shared match case gets its verdict`() {
    for (c in vectors.getValue("match").jsonArray) {
      val o = c.jsonObject
      val clip = o.getValue("clip").jsonPrimitive.content
      val query = o.getValue("query").jsonPrimitive.content
      assertEquals("$clip / $query", o.getValue("hit").jsonPrimitive.boolean, ClipSearch.matches(clip, ClipSearch.terms(query)))
    }
  }

  @Test fun `Arabic and Urdu spellings find each other`() {
    assertTrue(ClipSearch.matches("كِتابي", ClipSearch.terms("کتابی")))
    assertTrue(ClipSearch.matches("کتابی", ClipSearch.terms("كتابي")))
    assertTrue(ClipSearch.matches("مُحَمَّد", ClipSearch.terms("محمد")))
    assertTrue(ClipSearch.matches("پـاک‌ستان", ClipSearch.terms("پاکستان")))
    assertFalse(ClipSearch.matches("کتاب", ClipSearch.terms("قلم")))
  }

  @Test fun `all words must match, in any order, and a blank query matches nothing`() {
    assertTrue(ClipSearch.matches("Meet Ali at the BANK", ClipSearch.terms("bank ali")))
    assertFalse(ClipSearch.matches("Meet Ali", ClipSearch.terms("bank ali")))
    assertFalse(ClipSearch.matches("anything", ClipSearch.terms("  \t ")))
    assertFalse(ClipSearch.matches(null, ClipSearch.terms("a")))
    assertTrue(ClipSearch.terms("a b c d e f g h i j").size == 8)
    // Percent and underscore are plain characters, not wildcards.
    assertFalse(ClipSearch.matches("a_b", ClipSearch.terms("a%b")))
  }

  @Test fun `a saved text is found by its name, by its text and by a word of each`() {
    val searched = ClipSearch.searched("Bank account", "XX00 TEST 0000")
    for (q in listOf("bank", "test", "0000 bank")) assertTrue(q, ClipSearch.matches(searched, ClipSearch.terms(q)))
    assertFalse(ClipSearch.matches(searched, ClipSearch.terms("bank home")))
    assertEquals("a clip", ClipSearch.searched(null, "a clip"))
  }

  private data class Row(val id: Int, val text: String?)

  @Test fun `500 clips with Urdu and Arabic variants page in order`() {
    val rows = (1..500).map { i ->
      Row(
        i,
        when {
          i % 10 == 0 -> "كتابي نمبر $i" // Arabic yeh and kaf
          i % 10 == 5 -> "کتابی نمبر $i" // Urdu yeh and kaf
          i % 25 == 1 -> "مُحَمَّد $i"
          i % 50 == 2 -> null // an image or a hidden clip has no text
          else -> "clip number $i about lunch"
        },
      )
    }
    val all = ClipSearch.page(rows.asSequence(), { it.text }, "کتابی", 200, 0)
    // 50 tens + 50 fives, both spellings found by the Urdu query.
    assertEquals(100, all.size)
    assertEquals(listOf(5, 10, 15), all.take(3).map { it.id })
    assertEquals(100, ClipSearch.page(rows.asSequence(), { it.text }, "كتابي", 200, 0).size)
    // Paging: a page of 30 from offset 90 holds the last 10.
    assertEquals(all.drop(90).map { it.id }, ClipSearch.page(rows.asSequence(), { it.text }, "کتابی", 30, 90).map { it.id })
    assertEquals(10, ClipSearch.page(rows.asSequence(), { it.text }, "کتابی", 30, 90).size)
    // Two words, Latin and number.
    assertEquals(listOf(10), ClipSearch.page(rows.asSequence(), { it.text }, "كتابي 10", 200, 0).filter { it.id == 10 }.map { it.id })
    assertEquals(20, ClipSearch.page(rows.asSequence(), { it.text }, "محمد", 200, 0).size)
    assertEquals(0, ClipSearch.page(rows.asSequence(), { it.text }, "", 200, 0).size)
    assertEquals(200, ClipSearch.page(rows.asSequence(), { it.text }, "clip", 9999, 0).size)
    assertEquals(1, ClipSearch.page(rows.asSequence(), { it.text }, "clip", 0, -5).size)
  }

  @Test fun `presentation forms, full-width letters and no-break spaces fold to what the owner types`() {
    assertTrue(ClipSearch.matches("ﻛﺘﺎﺏ", ClipSearch.terms("کتاب"))) // Arabic presentation forms, as some PDFs copy them
    assertTrue(ClipSearch.matches("ＡＢＣ Bank", ClipSearch.terms("abc")))
    assertEquals(listOf("meet", "ali"), ClipSearch.terms("Meet\u00A0Ali"))
    assertEquals(listOf("meet", "ali"), ClipSearch.terms("Meet\u3000Ali"))
    assertTrue(ClipSearch.matches("Meet\u00A0Ali", ClipSearch.terms("meet ali")))
  }

  @Test fun `marks, tatweel and joiners alone are no query at all`() {
    for (q in listOf("\u064B\u0650", "\u0640\u0640", "\u200C\u200D", "\u0670")) assertEquals(q, emptyList<String>(), ClipSearch.terms(q))
  }

  @Test fun `emoji and a cut at the query limit do not break a search`() {
    assertTrue(ClipSearch.matches("Lunch 🍕 at 2", ClipSearch.terms("🍕")))
    val q = "a".repeat(ClipSearch.MAX_QUERY_CHARS - 1) + "😀"
    assertEquals(1, ClipSearch.terms(q).size)
    assertFalse(ClipSearch.matches("b", ClipSearch.terms(q)))
  }

  // Owner, 2026-12-02: normalize.ts now folds Urdu and Arabic digits to ASCII and the heh and yeh forms together, and so does this fold.
  @Test fun `Urdu digits and the two hehs fold together, as in normalize ts`() {
    assertTrue(ClipSearch.matches("۱۲۳", ClipSearch.terms("123")))
    assertTrue(ClipSearch.matches("123", ClipSearch.terms("١٢٣")))
    assertTrue(ClipSearch.matches("که", ClipSearch.terms("کہ")))
    assertTrue(ClipSearch.matches("علی", ClipSearch.terms("على")))
    assertFalse(ClipSearch.matches("کے", ClipSearch.terms("کی")))
  }
}
