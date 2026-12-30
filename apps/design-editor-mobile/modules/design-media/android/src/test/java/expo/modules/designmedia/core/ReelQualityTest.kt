package expo.modules.designmedia.core

import java.util.Random
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ReelQualityTest {
  private val day = 86_400_000L

  private fun photo(
    id: Long, dhash: Long = Random(id).nextLong(), w: Int = 300, h: Int = 200, lap: Float = 500f, mean: Float = 0.5f,
    spread: Float = 0.2f, vec: ByteArray = ByteArray(512).also { it[(id % 512).toInt()] = 100 }, takenAt: Long = id * day,
    pixels: Long = 12_000_000, print: Boolean = false,
  ) = CleanupPhoto(id, vec, PhotoScores(dhash, mean, spread, lap, w, h, 0.5f), 1000, takenAt, pixels, "DCIM/Camera/", print)

  private fun flag(fs: List<ReelFlag>, id: Long) = fs.single { it.id == id }

  @Test
  fun blurryUsesTheCleanUpDefaultThreshold() {
    val fs = reelFlags(listOf(photo(1, lap = BLUR_DEFAULT.toFloat() - 1f), photo(2, lap = BLUR_DEFAULT.toFloat() + 1f)))
    assertTrue(flag(fs, 1).blurry)
    assertFalse(flag(fs, 2).blurry)
  }

  @Test
  fun aSoftPhotoOfAnOldPrintIsNotBlurryInAReel() {
    val fs = reelFlags(listOf(photo(1, lap = 40f, print = true), photo(2, lap = 40f)))
    assertFalse(flag(fs, 1).blurry)
    assertTrue(flag(fs, 2).blurry)
  }

  @Test
  fun darkAndBlownOutNeedLowSpread() {
    val fs = reelFlags(listOf(
      photo(1, mean = 0.02f, spread = 0.01f), photo(2, mean = 0.99f, spread = 0.01f),
      photo(3, mean = 0.02f, spread = 0.3f), photo(4, mean = 0.5f, spread = 0.01f),
    ))
    assertTrue(flag(fs, 1).dark)
    assertTrue(flag(fs, 2).dark)
    assertFalse(flag(fs, 3).dark) // a dark scene with detail is not a dud
    assertFalse(flag(fs, 4).dark)
  }

  @Test
  fun copiesShareAGroupAndTheBiggestIsBest() {
    val noisy = java.lang.Long.parseUnsignedLong("fffffde5fdffd3d7", 16)
    val fs = reelFlags(listOf(photo(1, noisy, 300, 200, pixels = 12_000_000), photo(2, noisy, 150, 100, pixels = 3_000_000), photo(3)))
    assertEquals("copies:1", flag(fs, 1).group)
    assertEquals("copies:1", flag(fs, 2).group)
    assertTrue(flag(fs, 1).best)
    assertFalse(flag(fs, 2).best)
    assertNull(flag(fs, 3).group)
  }

  @Test
  fun lookalikesTakenMinutesApartShareAGroup() {
    val same = ByteArray(512).also { it[0] = 100; it[1] = 20 }
    val fs = reelFlags(listOf(photo(1, vec = same, takenAt = 1000, lap = 400f), photo(2, vec = same.clone(), takenAt = 61_000, lap = 300f), photo(3)))
    assertEquals(flag(fs, 1).group, flag(fs, 2).group)
    assertTrue(flag(fs, 1).group!!.startsWith("lookalikes:"))
    assertTrue(flag(fs, 1).best) // the sharper one
    assertNull(flag(fs, 3).group)
  }

  @Test
  fun everyPhotoComesBackOnceAndNothingIsFlaggedByDefault() {
    val ps = (1L..5L).map { photo(it) }
    val fs = reelFlags(ps)
    assertEquals(ps.map { it.id }, fs.map { it.id })
    assertTrue(fs.none { it.blurry || it.dark || it.group != null })
    assertEquals(emptyList<ReelFlag>(), reelFlags(emptyList()))
  }
}
