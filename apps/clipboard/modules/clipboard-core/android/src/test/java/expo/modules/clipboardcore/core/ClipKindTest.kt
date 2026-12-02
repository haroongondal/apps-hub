package expo.modules.clipboardcore.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class ClipKindTest {
  private fun kind(text: String) = ClipKind.of(false, text, null)

  @Test fun `a sensitive clip is a secret whatever it holds`() {
    for (t in listOf("hunter2", "482913", "", "https://example.com")) assertEquals(t, ClipKind.SECRET, ClipKind.of(true, t, null))
    assertEquals(ClipKind.SECRET, ClipKind.of(true, null, "image/png"))
  }

  @Test fun `four to eight digits alone are a code, three or nine are text`() {
    for (t in listOf("1234", "12345678", "\n482913\n", "\t4821 ")) assertEquals(t, ClipKind.CODE, kind(t))
    for (t in listOf("123", "123456789", "", " ")) assertEquals(t, ClipKind.TEXT, kind(t))
  }

  // A code typed or shown in Urdu or Arabic digits, or copied with a no-break space or a direction mark around it, is still only a code.
  @Test fun `codes in Urdu, Arabic or full-width digits, or wrapped in invisible marks, are codes`() {
    for (t in listOf(
      "۴۸۲۹۱۳", // Urdu (extended Arabic-Indic)
      "٤٨٢٩١٣", // Arabic-Indic
      "４８２９１３", // full-width
      "482913 ", // no-break space
      " 482913", // narrow no-break space
      "‏482913‏", // right-to-left mark, as an RTL message copies it
      "‎482913", // left-to-right mark
      "⁨482913⁩", // first-strong isolate, as Android wraps numbers in RTL text
      "﻿482913", // byte order mark
      "482913​", // zero-width space
    )) {
      assertEquals(t.map { "%04x".format(it.code) }.toString(), ClipKind.CODE, kind(t))
    }
  }

  @Test fun `digits in other text stay text as the design says`() {
    for (t in listOf("Your code is 482913", "G-482913", "۴۸۲۹۱۳ ہے", "۱۲۳", "۱۲۳۴۵۶۷۸۹", "4829١٣a")) {
      assertEquals(t, ClipKind.TEXT, kind(t))
    }
  }

  @Test fun `a uri clip is an image or a file by its type, and nothing at all is null`() {
    assertEquals(ClipKind.IMAGE, ClipKind.of(false, null, "image/webp"))
    assertEquals(ClipKind.FILE, ClipKind.of(false, null, "video/mp4"))
    assertNull(ClipKind.of(false, null, null))
  }

  // Owner ruling 2026-12-02 (same as Inflow): a clip that is only a code split by a space or dash is a code.
  @Test fun `a code alone split by a space or dash is a code, in any script's digits`() {
    for (t in listOf("482 913", "482-913", "48 21 93", "1234 5678", "12-34", " 482 913\n", "۴۸۲ ۹۱۳", "٤٨٢-٩١٣", "482\u00A0913", "\u200F482 913\u200F")) {
      assertEquals(t, ClipKind.CODE, kind(t))
    }
  }

  @Test fun `grouped digits that are too long, too short, oddly split or a date stay text`() {
    for (t in listOf(
      "1234 56789", "12 34 56 78 90", "1 2 3 4", "1-234", "48--21", "482 913 x", "Code 482 913",
      "0300-1234567", "2024-11-30", "30-11-2024", "12-11-24", "482-913 491-882", "482_913", "482.913", "482/913",
    )) {
      assertEquals(t, ClipKind.TEXT, kind(t))
    }
  }

  // Prune re-reads text rows an older build saved, so a code it stored as text is treated as a code (gone after 10 minutes, no text kept).
  @Test fun `a stored text row that is only a code counts as a code`() {
    for (t in listOf("۴۸۲۹۱۳", "482 913", "\u200F482913\u200F", "482913")) assertEquals(t, "code", ClipKind.effective("text", t))
    assertEquals("text", ClipKind.effective("text", "Your code is 482913"))
    assertEquals("text", ClipKind.effective("text", null))
    for (k in listOf("secret", "code", "image", "file")) assertEquals(k, k, ClipKind.effective(k, "482913"))
  }

  // Security review: what phones and apps actually put between the groups of a code.
  @Test fun `codes split by any space, dash or invisible mark, and in supplementary digits, are codes`() {
    val bold = "\uD835\uDFD2\uD835\uDFD6\uD835\uDFD0" // 482 in mathematical bold digits, one code point each, two UTF-16 chars
    for (t in listOf(
      "482\u202F913", // narrow no-break space
      "482\u2009913", // thin space
      "482\u2011913", // non-breaking hyphen
      "482\u2010913", "482\u2012913", "482\u2013913", "482\u2014913", "482\u2015913", "482\u2212913", // hyphen, dashes, minus
      "482\u200F913", "482\u200E913", "482 \u200F913", "482\u200E-\u200E913", // RLM and LRM between the groups
      "48  21", "48 - 21", "48\u2009\u200F21\u2009\u200F93",
      "$bold $bold", "$bold-$bold", "${bold}913", "$bold$bold",
    )) {
      assertEquals(t.map { "%04x".format(it.code) }.toString(), ClipKind.CODE, kind(t))
    }
    for (t in listOf("$bold $bold $bold 1", "$bold$bold$bold", "12\u201311\u201324")) assertEquals(t, ClipKind.TEXT, kind(t))
  }

  @Test(timeout = 5_000) fun `a huge clip of spaces and digit pairs is sorted quickly`() {
    val gaps = "\u2009\u200F".repeat(100_000)
    assertEquals(ClipKind.TEXT, kind("48$gaps-${gaps}21${gaps}x"))
    assertEquals(ClipKind.TEXT, kind("12 34 ".repeat(50_000)))
  }
}
