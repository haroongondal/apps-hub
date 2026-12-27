package expo.modules.designmedia.core

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ReelCopyTest {
  @Test fun aPictureIsPlacedWholeInTheMiddleOfTheFrame() {
    assertArrayEquals(intArrayOf(0, 555, 1080, 1365), contained(4000, 3000, 1080, 1920))
    assertArrayEquals(intArrayOf(656, 0, 1264, 1080), contained(1080, 1920, 1920, 1080))
    assertArrayEquals(intArrayOf(0, 0, 1080, 1920), contained(540, 960, 1080, 1920))
  }

  @Test fun anEditedPhotoGetsANewCopyAndTheSameRequestTheSameOne() {
    val ask = CopyRequest(90, null, null)
    val name = copyName("content://media/external/images/media/7", 1000, ask)
    assertEquals(name, copyName("content://media/external/images/media/7", 1000, CopyRequest(90, null, null)))
    val others = listOf(copyName("content://media/external/images/media/7", 1001, ask), copyName("content://media/external/images/media/8", 1000, ask),
      copyName("content://media/external/images/media/7", 1000, CopyRequest(0, null, 1080 to 1920)))
    assertEquals("each its own file", 4, (others + name).toSet().size)
    assertTrue(name, Regex("[0-9a-f]{32}\\.jpg").matches(name))
  }

  // Forty groups in one shape, then in three more: the first shape's copies may belong to a reel still being made.
  @Test fun aCopyInUseInTheLastHourIsNeverDeleted() {
    val now = 10_000_000_000L
    val minute = 60_000L
    val fresh = (0 until 160).map { "new$it" to now - it * 1000L }
    val old = (0 until 100).map { "old$it" to now - 90 * minute - it * minute }
    assertEquals(emptyList<String>(), copiesToDelete(fresh, now))
    assertEquals("the hour's copies fill the room, so every older one goes", old.map { it.first }.toSet(), copiesToDelete(old + fresh, now).toSet())
    assertEquals("the oldest past the newest 80", (80 until 100).map { "old$it" }, copiesToDelete(old, now))
  }

  @Test fun aCopyRequestIsCheckedBeforeAnyWork() {
    assertEquals(CopyRequest(90, null, null), copyRequest(90, null, 0, 0))
    assertEquals(CopyRequest(0, FaceBox(0.0, 0.2, 1.0, 0.6), 1080 to 1920), copyRequest(0, listOf(0.0, 0.2, 1.0, 0.6), 1080, 1920))
    for (bad in listOf(copyRequest(45, null, 0, 0), copyRequest(0, listOf(0.0, 0.5, 1.0, 0.9), 0, 0), copyRequest(0, listOf(0.0, 1.0), 0, 0),
      copyRequest(0, listOf(0.0, Double.NaN, 1.0, 1.0), 0, 0), copyRequest(0, null, 1080, 0), copyRequest(0, null, 90_000, 90_000), copyRequest(0, null, -1, -1))) assertNull(bad)
  }
}
