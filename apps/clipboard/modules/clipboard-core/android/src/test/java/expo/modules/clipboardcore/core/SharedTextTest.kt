package expo.modules.clipboardcore.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class SharedTextTest {
  @Test fun `plain text is kept as it is`() {
    val p = SharedText.prepare("Meet Ali at 5")!!
    assertEquals(ClipKind.TEXT, p.kind)
    assertEquals("Meet Ali at 5", p.text)
  }

  @Test fun `text over 2000 characters is cut to 2000`() {
    val p = SharedText.prepare("a".repeat(5000))!!
    assertEquals(2000, p.text!!.length)
    assertEquals(2000, SharedText.prepare("a".repeat(2000))!!.text!!.length)
    assertEquals(2000, SharedText.prepare("a".repeat(2001))!!.text!!.length)
  }

  @Test fun `the cut never leaves half of an emoji`() {
    val text = "a".repeat(1999) + "😀" + "tail"
    val p = SharedText.prepare(text)!!
    assertEquals("a".repeat(1999), p.text)
    assertTrue(p.text!!.none { Character.isSurrogate(it) })
  }

  @Test fun `a one-time code stores no text`() {
    for (code in listOf("123456", " 4821 ", "12345678")) {
      val p = SharedText.prepare(code)!!
      assertEquals(code, ClipKind.CODE, p.kind)
      assertNull(code, p.text)
    }
  }

  @Test fun `digits that are not a code stay text`() {
    assertEquals(ClipKind.TEXT, SharedText.prepare("123")!!.kind)
    assertEquals(ClipKind.TEXT, SharedText.prepare("123456789")!!.kind)
    assertEquals(ClipKind.TEXT, SharedText.prepare("code 123456")!!.kind)
  }

  @Test fun `nothing or blanks is nothing to save`() {
    assertNull(SharedText.prepare(null))
    assertNull(SharedText.prepare(""))
    assertNull(SharedText.prepare("  \n\t "))
  }

  @Test fun `a code inside a long text is checked after the cut`() {
    val p = SharedText.prepare("1234" + " ".repeat(3000))!!
    assertEquals(ClipKind.CODE, p.kind)
  }

  @Test fun `the preview is the whole text that would be saved, and a code shows none`() {
    val long = "a".repeat(1990) + " http://x.example"
    val p = SharedText.prepare(long)!!
    assertEquals(p.text, SharedText.preview(p))
    assertEquals(2000, SharedText.preview(p).length)
    val code = SharedText.prepare("123456")!!
    assertEquals(SharedText.CODE_NOTICE, SharedText.preview(code))
    assertTrue(!SharedText.preview(code).contains("123456"))
  }

  @Test fun `saving the newest clip again says it is already saved, not that nothing was saved`() {
    val o = SharedText.outcome(added = false, pinned = false, stored = true)
    assertEquals(SharedText.Outcome.ALREADY, o)
    assertEquals("Already saved in Clipboard.", SharedText.toast(o))
    assertEquals("Nothing was saved.", SharedText.toast(SharedText.outcome(added = false, pinned = false, stored = false)))
    assertEquals("Saved to Clipboard.", SharedText.toast(SharedText.outcome(added = true, pinned = false, stored = true)))
    assertEquals("Pinned in Clipboard.", SharedText.toast(SharedText.outcome(added = false, pinned = true, stored = true)))
  }
}
