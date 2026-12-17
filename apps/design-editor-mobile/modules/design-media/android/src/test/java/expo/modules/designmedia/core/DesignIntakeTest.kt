package expo.modules.designmedia.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class DesignIntakeTest {
  private val send = "android.intent.action.SEND"
  private val view = "android.intent.action.VIEW"

  @Test
  fun onlyAJsonFileSentOrOpenedIsADesign() {
    assertTrue(isDesignIntent(send, "application/json"))
    assertTrue(isDesignIntent(view, "Application/JSON; charset=utf-8"))
    assertFalse(isDesignIntent(send, "image/png"))
    assertFalse(isDesignIntent(send, "text/plain"))
    assertFalse(isDesignIntent("android.intent.action.SEND_MULTIPLE", "application/json"))
    assertFalse(isDesignIntent(view, null))
    assertFalse(isDesignIntent(null, "application/json"))
  }

  @Test
  fun viewReadsItsDataAndSendItsStream() {
    assertEquals("content://files.app/d/1", designSource(view, "content://files.app/d/1", "content://other/x") { false })
    assertEquals("content://mail.app/a/2", designSource(send, null, "content://mail.app/a/2") { false })
    assertNull(designSource(send, "content://files.app/d/1", null) { false })
    assertNull(designSource("android.intent.action.SEND_MULTIPLE", null, "content://a/1") { false })
  }

  @Test
  fun onlyContentAddressesFromOtherAppsAreRead() {
    assertNull(designSource(view, "file:///data/data/com.haroon.designeditor/files/autosave.json", null) { false })
    assertNull(designSource(view, "https://example.com/d.json", null) { false })
    assertNull(designSource(view, "content://own.authority@evil/x", null) { false })
    assertNull(designSource(view, "content://x:1/x", null) { false })
    assertNull(designSource(view, "content://com.haroon.designeditor.fileprovider/f/autosave.json", null) { it == "com.haroon.designeditor.fileprovider" })
  }

  @Test
  fun aDesignStartsWithABrace() {
    assertTrue(looksLikeDesign("{\"W\":1}".map { it.code }))
    assertTrue(looksLikeDesign(listOf(0xEF, 0xBB, 0xBF, 0x0A, 0x20) + "{".map { it.code }))
    assertFalse(looksLikeDesign("[1,2]".map { it.code }))
    assertFalse(looksLikeDesign(listOf(0x89, 0x50, 0x4E, 0x47)))
    assertFalse(looksLikeDesign(emptyList()))
  }

  @Test
  fun theCapIsThirtyMegabytesAndCopiesAreNamedByTime() {
    assertEquals(30L * 1024 * 1024, DESIGN_MAX_BYTES)
    assertEquals("1700.json", designCopyName(1700))
  }
}
