package expo.modules.audiochunks.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class ShortcutLinksTest {
  @Test
  fun theFixedLinksAreForwardedAsTheyAre() {
    for (link in listOf("pdfeditor://?capture=voice", "pdfeditor://meeting", "pdfeditor://?capture=note", "pdfeditor://scan/capture", "pdfeditor://?capture=ask")) {
      assertEquals(link, ShortcutLinks.forward(link))
    }
  }

  @Test
  fun anythingElseIsDropped() {
    for (data in listOf(
      null, "", "pdfeditor://", "pdfeditor://share?inbox=abc", "pdfeditor://meeting?x=1", "pdfeditor://?capture=voice&x=1",
      "PDFEDITOR://meeting", "pdfeditor://Meeting", " pdfeditor://meeting", "https://example.com", "content://x/y",
      "pdfeditor://?capture=record", "pdfeditor://scan/review", "pdfeditor://scan/capture?x=1", "intent://meeting#Intent;scheme=pdfeditor;end",
    )) {
      assertNull(data, ShortcutLinks.forward(data))
    }
  }
}
