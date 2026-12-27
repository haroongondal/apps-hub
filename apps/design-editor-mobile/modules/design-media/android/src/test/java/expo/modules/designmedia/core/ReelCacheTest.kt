package expo.modules.designmedia.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ReelCacheTest {
  private val p = PixelSignals(0.5, 12.25, 0.1, 0.62, 0.3)

  @Test fun measuresRoundTripWithAndWithoutFaces() {
    val rows = mapOf(
      7L to (100L to ReelMeasure(true, 312.5, p)),
      9L to (200L to ReelMeasure(false, 40.0, p, emptyList())),
      3L to (300L to ReelMeasure(true, 1.0, p, listOf(FaceBox(0.1, 0.2, 0.15, 0.2), FaceBox(0.6, 0.25, 0.1, 0.12)))),
    )
    val back = ReelCache.decode(ReelCache.encode(rows))
    assertEquals(rows.keys, back.keys)
    assertEquals(100L, back.getValue(7L).first)
    assertNull(back.getValue(7L).second.faces)
    assertEquals(emptyList<FaceBox>(), back.getValue(9L).second.faces)
    assertEquals(2, back.getValue(3L).second.faces!!.size)
    assertEquals(0.62, back.getValue(7L).second.pixels.rhythm, 1e-9)
    assertTrue(back.getValue(7L).second.camera)
  }

  @Test fun thePictureInsideBlackBarsIsKeptWithOrWithoutFaces() {
    val area = FaceBox(0.0, 0.2, 1.0, 0.6)
    val rows = mapOf(
      1L to (5L to ReelMeasure(false, 2.0, p, null, area)),
      2L to (5L to ReelMeasure(false, 2.0, p, listOf(FaceBox(0.1, 0.3, 0.2, 0.2)), area)),
    )
    val back = ReelCache.decode(ReelCache.encode(rows))
    assertEquals(rows, back)
    assertEquals(emptyMap<Long, Any>(), ReelCache.decode("3 5 0 1 1 1 1 1 1 ? 0,0.5,1,0.9"))
  }

  @Test fun badLinesAreSkippedNotFatal() {
    val good = ReelCache.encode(mapOf(1L to (5L to ReelMeasure(false, 2.0, p))))
    val text = "junk\n1 2 3\nx 5 0 1 1 1 1 1 1\n2 5 7 1 1 1 1 1 1\n3 5 0 NaN 1 1 1 1 1\n4 5 0 1 1 1 1 1 1 0.9,0.9,0.5,0.5\n" + good
    val back = ReelCache.decode(text)
    assertEquals(setOf(1L, 4L), back.keys)
    assertEquals(emptyList<FaceBox>(), back.getValue(4L).second.faces) // the box outside the photo is dropped
    assertEquals(emptyMap<Long, Any>(), ReelCache.decode(null))
  }

  @Test fun aFaceBoxFromTheEyesStaysInsideThePhoto() {
    val b = ReelCache.faceBox(256.0, 200.0, 40.0, 512, 384)!!
    assertEquals(80.0 / 512, b.w, 1e-9)
    assertTrue(b.x >= 0 && b.y >= 0 && b.x + b.w <= 1 && b.y + b.h <= 1)
    val edge = ReelCache.faceBox(5.0, 5.0, 40.0, 512, 384)!!
    assertEquals(0.0, edge.x, 0.0)
    assertNull(ReelCache.faceBox(10.0, 10.0, 0.0, 512, 384))
  }

  @Test fun aCameraOriginalHasAMakeOrModel() {
    assertTrue(ReelCache.cameraOriginal("Google", null))
    assertTrue(ReelCache.cameraOriginal(null, "Pixel 8"))
    assertFalse(ReelCache.cameraOriginal(" ", null))
    assertFalse(ReelCache.cameraOriginal(null, null))
  }
}
