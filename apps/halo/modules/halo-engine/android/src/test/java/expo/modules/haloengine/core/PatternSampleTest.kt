package expo.modules.haloengine.core

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class PatternSampleTest {
  private val colours = intArrayOf(0xFF22D3EE.toInt(), 0xFFA78BFA.toInt())
  private val ids = Patterns.all.map { it().id }

  private fun sample(id: String) = DrawList().also { PatternSample.draw(id, colours, it) }

  private fun DrawList.shape() = (0 until opCount).flatMap { i -> List(2 * count[i]) { k -> points[start[i] + k] } + size[i] }.toFloatArray()

  @Test fun everyStyleShowsSomethingToSee() {
    for (id in ids) {
      val d = sample(id)
      val seen = (0 until d.opCount).count { (d.color[it] ushr 24) > 60 && d.size[it] >= 1f }
      assertTrue("$id draws $seen clear shapes", seen >= 1)
    }
  }

  @Test fun aPictureIsTheSameEveryTime() {
    for (id in ids) assertArrayEquals(id, sample(id).shape(), sample(id).shape(), 0f)
  }

  @Test fun noTwoStylesLookTheSame() {
    val shapes = ids.map { sample(it).shape().toList() }
    assertEquals(ids.size, shapes.toSet().size)
    assertNotEquals(sample("comet").shape().toList(), sample("rain").shape().toList())
  }

  @Test fun itStaysInsideThePicture() {
    for (id in ids) {
      val d = sample(id)
      for (i in 0 until d.opCount) for (k in 0 until d.count[i]) {
        val x = d.points[d.start[i] + 2 * k]
        val y = d.points[d.start[i] + 2 * k + 1]
        assertTrue("$id ($x, $y)", x in -d.glow[i]..PatternSample.WIDTH + d.glow[i] && y in -d.glow[i]..PatternSample.HEIGHT + d.glow[i])
      }
    }
  }
}
