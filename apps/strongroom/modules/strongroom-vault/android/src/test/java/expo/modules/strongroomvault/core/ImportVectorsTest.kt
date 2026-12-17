package expo.modules.strongroomvault.core

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Test

/** The extension's import-vectors.test.ts reads this same file, so both importers treat blank names and notes alike. */
class ImportVectorsTest {
  @Test fun namesAndNotesOfOnlyWhitespaceOrFormatCharactersAreBlankTheSameAsTheExtension() {
    val cases = Json.parseToJsonElement(javaClass.classLoader!!.getResource("import-vectors.json")!!.readText()).jsonObject["cases"]!!.jsonArray
    for (c in cases.map { it.jsonObject }) {
      val why = c["why"]!!.jsonPrimitive.content
      val r = GoogleImport.parse(c["csv"]!!.jsonPrimitive.content, 1)
      val want = c["logins"]!!.jsonArray.map { l -> l.jsonArray.map { it.jsonPrimitive.content } }
      assertEquals(why, want, r.logins.map { listOf(it.name, it.note) })
      assertEquals(why, c["merged"]!!.jsonPrimitive.int, r.merged)
    }
  }

  @Test fun blankTextCountsFormatCharactersAndKotlinWhitespace() {
    for (s in listOf("", " ", "﻿", "​‮", "\u001C", "󠀁")) assertEquals(s, true, isBlankText(s))
    for (s in listOf("a", "­", "a﻿", "\u0000")) assertEquals(s, s == "­", isBlankText(s))
  }
}
