package expo.modules.inflowcore.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class HtmlTextTest {
  @Test fun tableCellsStaySeparate() {
    assertEquals("Amount\nPKR 1,700.00/-", HtmlText.toPlain("<tr><td>Amount</td><td>PKR&nbsp;1,700.00/-</td></tr>"))
  }

  @Test fun styleDroppedAndBreaksKept() {
    assertEquals("a\nb", HtmlText.toPlain("<style>p{}</style><p>a<br>b</p>"))
  }

  @Test fun entitiesDecodedOnce() {
    assertEquals("&'A", HtmlText.toPlain("&amp;&#39;&#x41;"))
    assertEquals("&lt;", HtmlText.toPlain("&amp;lt;"))
  }

  @Test fun inlineTagsKeepTheSpace() {
    assertEquals("PKR 5", HtmlText.toPlain("<b>PKR</b> <span>5</span>"))
  }

  @Test fun headScriptAndCommentsDropped() {
    assertEquals("hi", HtmlText.toPlain("<html><head><title>t</title></head><body><!-- x --><script>var a=1;</script>hi</body></html>"))
  }

  @Test fun inlineTagsWithoutSpaceBecomeASpace() {
    assertEquals("a b", HtmlText.toPlain("a<i>b</i>"))
  }

  @Test fun rawNoBreakSpaceBecomesASpace() {
    assertEquals("Amount\nPKR 1,700.00/-", HtmlText.toPlain("<tr><td>Amount</td><td>PKR\u00A01,700.00/-</td></tr>"))
    val html = "<p>" + Samples.ALFALAH_EMAIL.replace("PKR 1,700.00/-", "PKR\u00A01,700.00/-") + "</p>"
    assertEquals(170000L, BankParser.parse(HtmlText.toPlain(html))?.amountMinor)
  }

  // A hostile HTML part full of unclosed openers used to cost quadratic time (400 KB took 270 s on the inflow-gmail thread).
  private fun quick(html: String) {
    val t0 = System.nanoTime()
    HtmlText.toPlain(html)
    val ms = (System.nanoTime() - t0) / 1_000_000
    assertTrue("${html.length} chars took $ms ms", ms < 5_000)
  }

  @Test fun unclosedTagsStayLinear() = quick("<p>x</p>" + "<a".repeat(1_000_000))

  @Test fun unclosedCommentsAndBlocksStayLinear() {
    quick("<!--".repeat(500_000))
    quick("<script>".repeat(250_000))
    quick("<!--".repeat(100_000) + "<script>".repeat(100_000) + "<style x".repeat(50_000) + "<head".repeat(50_000))
    quick("<script>" + "</script".repeat(250_000))
  }

  @Test fun blocksDroppedAsBefore() {
    assertEquals("a b", HtmlText.toPlain("a<!-- <script>x</script> -->b"))
    assertEquals("a b", HtmlText.toPlain("a<SCRIPT type=x>if (a<b) c()</script >b"))
    assertEquals("a b", HtmlText.toPlain("a<script></scriptx></script>b"))
    assertEquals("x", HtmlText.toPlain("<head><title>t</title></HEAD>x"))
    assertEquals("<!-- a b", HtmlText.toPlain("<!-- a<style>p{}</style>b"))
    assertEquals("a <!-- b", HtmlText.toPlain("a<!--c--><!-- b"))
    assertEquals("x", HtmlText.toPlain("<header>x</header>"))
  }

  // Wave 16 fuzz: a numeric reference decoded to a control character or half of a surrogate pair, and a raw control character went
  // through, into the email text that is shown, searched and sent to the AI. Old mail writes Windows-1252 codes (&#146; for ’).
  @Test fun theTextHoldsNoControlCharacterOrBrokenPair() {
    assertEquals("Don\u2019t \u2013 \u20AC5\u2026", HtmlText.toPlain("Don&#146;t &#150; &#128;5&#x85;"))
    assertEquals("ab", HtmlText.toPlain("a&#7;&#x1B;&#127;&#x81;\u0000\u0007b"))
    assertEquals("&#0; &#xD800; &#xdfff;", HtmlText.toPlain("&#0; &#xD800; &#xdfff;"))
    assertEquals("a\n\nb c", HtmlText.toPlain("a<br>&#11;&#12;<br>b\tc"))
    assertEquals("\uD83D\uDE00", HtmlText.toPlain("&#x1F600;"))
  }
}
