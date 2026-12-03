package expo.modules.inflowcore.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Wave 16: HtmlText.toPlain on mutated bank emails and generated markup. Its output is the email text shown and parsed. */
class HtmlTextFuzzTest {
  private fun eml(name: String) = String(javaClass.getResourceAsStream("/email/$name")!!.readBytes(), Charsets.UTF_8)

  private val fixtures = listOf(
    eml("ubl.eml").substringAfter("\n\n"), eml("alfalah.eml"),
    "<tr><td>Amount</td><td>PKR&nbsp;1,700.00/-</td></tr>", "<p>a &lt; b &amp;&amp; c &gt; d</p><br/>&#1576;&#x627;&#X1F600;",
    "<!-- x --><style>p{}</style><script>alert(1)</script><head><title>t</title></head><b>Body</b>",
    "<div>one</div>\r\n\r\n\r\n<div>two</div>\t\t<span> three </span>", "a < b and c > d", "<<a>>", "&#0;&#7;&#x1B;&#xD800;&#1114112;&#xFFFF;&#127;&#x85;",
  )

  private fun invariants(html: String, plain: String) {
    Fuzz.shownClean(plain)?.let { throw AssertionError("shown text has a $it: \"${Fuzz.show(plain)}\"") }
    assertFalse("\\r left", '\r' in plain)
    assertFalse("three line breaks", "\n\n\n" in plain)
    assertEquals("trimmed", plain.trim(), plain)
    for (line in plain.lines()) assertEquals("line trimmed", line.trim(), line)
    assertTrue("never longer than the markup", plain.length <= html.length)
  }

  @Test fun mutatedMarkupGivesCleanText() {
    // Mail reaches HtmlText decoded by a charset, so it never holds half a surrogate pair; a numeric reference may name one.
    Fuzz.each("html mutant", Fuzz.mutants(16_401L, fixtures, 4000).map(Fuzz::decoded)) { html -> invariants(html, HtmlText.toPlain(html)) }
  }

  // Generated markup with a known text in it: the text comes out whole, whatever wraps it.
  @Test fun generatedMarkupKeepsItsText() {
    val r = FuzzRng(16_402L)
    val words = listOf("PKR 1,700.00/-", "Transaction ID: 1430551744", "علی خان", "Amount", "😀 ok", "a&b", "x<y")
    val cases = List(3000) {
      val word = r.pick(words)
      val escaped = word.replace("&", if (r.chance(50)) "&amp;" else "&#38;").replace("<", "&lt;")
      var html = escaped
      repeat(r.range(1, 6)) {
        html = when (r.int(6)) {
          0 -> "<td class=\"a\">$html</td>"
          1 -> "<p>$html</p>"
          2 -> "<!-- note < > -->$html<!--x-->"
          3 -> "<style>.a{}</style>$html<script type=\"t\">var a = '<p>';</script >"
          4 -> "<span\nstyle='x'>$html</span>"
          else -> "<br/>$html<br>"
        }
      }
      word to html
    }
    Fuzz.each("html grammar", cases, describe = { Fuzz.show(it.second) }) { (word, html) ->
      val plain = HtmlText.toPlain(html)
      invariants(html, plain)
      assertEquals(word, plain.replace("\n", " ").trim())
    }
  }

  @Test fun hostileMarkupStaysQuick() {
    val parts = listOf("<!--", "<script", "<style", "<head", "</script", "<a ", "<", "&#", "&#x", "&amp", "-->", "<br", "</p", "\n", " ")
    val r = FuzzRng(16_403L)
    val inputs = parts.map { it.repeat(100_000 / it.length) } + List(30) { List(20_000) { r.pick(parts) }.joinToString("") }
    Fuzz.each("html long", inputs, limitMs = 2000) { html -> assertNull(Fuzz.shownClean(HtmlText.toPlain(html))) }
  }
}
