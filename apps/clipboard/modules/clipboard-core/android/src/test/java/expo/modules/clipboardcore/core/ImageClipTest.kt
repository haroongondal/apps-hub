package expo.modules.clipboardcore.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ImageClipTest {
  private fun bytes(vararg b: Int) = ByteArray(b.size) { b[it].toByte() }
  private val png = bytes(0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0, 0)
  private val jpeg = bytes(0xFF, 0xD8, 0xFF, 0xE0, 0)
  private val webp = bytes(0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50)

  @Test fun `real PNG JPEG and WebP bytes are recognised`() {
    assertEquals("image/png", ImageClip.sniff(png))
    assertEquals("image/jpeg", ImageClip.sniff(jpeg))
    assertEquals("image/webp", ImageClip.sniff(webp))
  }

  @Test fun `other bytes are refused whatever the declared type`() {
    assertNull(ImageClip.sniff("GIF89a".toByteArray()))
    assertNull(ImageClip.sniff("<svg xmlns".toByteArray()))
    assertNull(ImageClip.sniff(bytes(0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x41, 0x56, 0x49, 0x20)))
    assertNull(ImageClip.sniff(bytes(0x89, 0x50)))
    assertNull(ImageClip.sniff(ByteArray(0)))
  }

  @Test fun `size limit is 25 MB inclusive and empty is refused`() {
    assertTrue(ImageClip.sizeAllowed(1))
    assertTrue(ImageClip.sizeAllowed(25L * 1024 * 1024))
    assertFalse(ImageClip.sizeAllowed(25L * 1024 * 1024 + 1))
    assertFalse(ImageClip.sizeAllowed(0))
  }

  @Test fun `accept needs both a good size and real image bytes`() {
    assertEquals("image/png", ImageClip.accept(1000, png))
    assertNull(ImageClip.accept(ImageClip.MAX_BYTES + 1, png))
    assertNull(ImageClip.accept(1000, "%PDF-1.7".toByteArray()))
  }

  @Test fun `a sweep keeps files of live clips and removes the rest`() {
    val names = listOf("1", "2", "3.png", "4.png", "notes.txt", "")
    assertEquals(listOf("2", "4.png", "notes.txt", ""), ImageClip.orphans(names, setOf(1L, 3L)))
    assertEquals(names, ImageClip.orphans(names, emptySet()))
  }

  @Test fun `names map back to clip ids`() {
    assertEquals(12L, ImageClip.idOf(ImageClip.fileName(12)))
    assertEquals(12L, ImageClip.idOf(ImageClip.thumbName(12)))
    assertNull(ImageClip.idOf("../12"))
  }

  @Test fun `our own provider's images are not saved again`() {
    assertTrue(ImageClip.isOwnUri(ImageClip.AUTHORITY))
    assertFalse(ImageClip.isOwnUri("media"))
    assertFalse(ImageClip.isOwnUri(null))
  }

  @Test fun `thumbnail keeps the aspect ratio and never grows or hits zero`() {
    assertEquals(160 to 80, ImageClip.thumbSize(4000, 2000))
    assertEquals(80 to 160, ImageClip.thumbSize(1000, 2000))
    assertEquals(100 to 50, ImageClip.thumbSize(100, 50))
    assertEquals(160 to 1, ImageClip.thumbSize(100000, 10))
    assertEquals(1 to 1, ImageClip.thumbSize(0, 0))
  }

  @Test fun `only a content address that is not ours is opened`() {
    assertTrue(ImageClip.uriAllowed("content", "media"))
    assertFalse(ImageClip.uriAllowed("file", "media"))
    assertFalse(ImageClip.uriAllowed("http", "example.com"))
    assertFalse(ImageClip.uriAllowed(null, "media"))
    assertFalse(ImageClip.uriAllowed("content", null))
    assertFalse(ImageClip.uriAllowed("content", ""))
    assertFalse(ImageClip.uriAllowed("content", ImageClip.AUTHORITY))
    assertFalse(ImageClip.uriAllowed("content", ImageClip.LINK_AUTHORITY))
  }

  @Test fun `the read has a 5 second limit and stale temp files are swept`() {
    assertFalse(ImageClip.timedOut(1000, 5999))
    assertTrue(ImageClip.timedOut(1000, 6000))
    assertFalse(ImageClip.staleTemp(0, 59_999))
    assertTrue(ImageClip.staleTemp(0, 60_000))
  }

  // Android's resolver strips a "<user>@" prefix and opens the provider behind it, so "0@<ours>" is our own provider. The merged manifest also
  // brings in providers of our own that Clipboard does not name (expo-file-system serves all of files/, androidx startup).
  @Test fun `our own providers are refused with a user prefix and under any name of ours`() {
    for (auth in listOf(
      "0@com.haroon.clipboard.clipimages", "10@com.haroon.clipboard.clipimages", "0@com.haroon.clipboard.applink", "x@0@com.haroon.clipboard.clipimages",
      "com.haroon.clipboard.FileSystemFileProvider", "0@com.haroon.clipboard.FileSystemFileProvider", "com.haroon.clipboard.androidx-startup",
      "com.haroon.clipboard",
    )) {
      assertTrue(auth, ImageClip.isOwnUri(auth))
      assertFalse(auth, ImageClip.uriAllowed("content", auth))
    }
  }

  @Test fun `other apps' images are allowed, including from another profile`() {
    for (auth in listOf("media", "10@media", "com.google.android.apps.photos.contentprovider", "com.haroon.clipboardx", "com.haroon.pdfeditor.share",
      "com.android.providers.media.documents")) {
      assertFalse(auth, ImageClip.isOwnUri(auth))
      assertTrue(auth, ImageClip.uriAllowed("content", auth))
    }
    assertFalse(ImageClip.uriAllowed("content", "0@"))
    assertFalse(ImageClip.uriAllowed("CONTENT", "media"))
  }

  @Test fun `magic bytes need the whole signature, and size is checked on the bytes read`() {
    assertNull(ImageClip.sniff(bytes(0xFF, 0xD8)))
    assertNull(ImageClip.sniff(bytes(0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42)))
    assertNull(ImageClip.sniff(bytes(0x00, 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A)))
    assertEquals("image/png", ImageClip.accept(ImageClip.MAX_BYTES, png))
    assertNull(ImageClip.accept(0, png))
    assertNull(ImageClip.accept(-1, png))
  }

  @Test fun `names that are not ours are swept, never parsed into another id`() {
    for (n in listOf("1.png.png", "1.jpg", "-1", "1e3", "99999999999999999999", ".png", "1 ")) {
      assertEquals(n, listOf(n), ImageClip.orphans(listOf(n), setOf(1L, 12L, 1000L)))
    }
  }

  // Phone check 2026-12-27: the same Chrome picture copied twice made two rows, because each copy had a new address.
  @Test fun sameBytesComparesThePictureItself() {
    fun same(a: ByteArray, b: ByteArray) = ImageClip.sameBytes(a.inputStream(), b.inputStream())
    val picture = ByteArray(5_000) { it.toByte() }
    assertTrue(same(picture, picture.copyOf()))
    assertFalse(same(picture, picture.copyOf().also { it[4_999] = 0 }))
    assertFalse(same(picture, picture.copyOf(4_999)))
  }
}
