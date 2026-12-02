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

  @Test fun `digits in other text, or grouped, stay text as the design says`() {
    for (t in listOf("Your code is 482913", "G-482913", "482 913", "482-913", "۴۸۲۹۱۳ ہے", "۱۲۳", "۱۲۳۴۵۶۷۸۹", "4829١٣a")) {
      assertEquals(t, ClipKind.TEXT, kind(t))
    }
  }

  @Test fun `a uri clip is an image or a file by its type, and nothing at all is null`() {
    assertEquals(ClipKind.IMAGE, ClipKind.of(false, null, "image/webp"))
    assertEquals(ClipKind.FILE, ClipKind.of(false, null, "video/mp4"))
    assertNull(ClipKind.of(false, null, null))
  }
}
