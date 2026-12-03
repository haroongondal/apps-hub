package expo.modules.clipboardcore.core

import kotlin.random.Random
import org.junit.Assert.assertEquals
import org.junit.Test

/**
 * Wave 23 state machine of an image clip's row and files when the process dies at any step. ClipStore (SQLite and files, needs Android)
 * is mirrored step for step: a capture saves the row (and marks it as being written, under the store's lock), writes the thumbnail, moves
 * the image in, then unmarks it; a failed move deletes the row; delete and clear all remove the row and then the files; a full sweep (the
 * first use in each process, then hourly) deletes the rows ImageClip.broken names and the files ImageClip.orphans names. The process can
 * die between any two of those steps, losing what it was doing and its marks.
 *
 * After every full sweep: every image row has its image file (a row that shows nothing and cannot be put back never survives a sweep),
 * every file has its row, and a capture still being written in this process is never deleted under it.
 */
class ClipImageDeathStateMachineTest {
  private class Capture(val id: Long) { var step = 0 }

  private fun play(seed: Int) {
    val r = Random(seed)
    val trace = ArrayList<String>()
    fun fail(what: String): Nothing = throw AssertionError("seed $seed: $what\n  " + trace.takeLast(14).joinToString("\n  "))

    val rows = sortedMapOf<Long, String>() // id -> kind
    val images = sortedSetOf<String>() // files/clips
    val thumbs = sortedSetOf<String>() // files/clip-thumbs
    var nextId = 1L
    val writing = HashSet<Long>()
    val captures = ArrayList<Capture>()

    fun sweep() {
      val gone = ImageClip.broken(rows.filterValues { it == ClipKind.IMAGE.id }.keys, images.toList(), writing)
      for (id in gone) {
        if (id in writing) fail("the sweep deleted clip $id while this process was still writing its image")
        rows.remove(id)
      }
      gone.forEach { images.remove(ImageClip.fileName(it)); thumbs.remove(ImageClip.thumbName(it)) }
      val live = rows.keys.toSet()
      ImageClip.orphans(images.toList(), live).forEach { images.remove(it) }
      ImageClip.orphans(thumbs.toList(), live).forEach { thumbs.remove(it) }
      trace += "full sweep (deleted $gone)"
      for ((id, kind) in rows) if (kind == ClipKind.IMAGE.id && id !in writing && ImageClip.fileName(id) !in images) fail("image clip $id has no image after a sweep")
      for (name in images) if (ImageClip.idOf(name) !in rows.keys) fail("image $name has no clip after a sweep")
    }

    fun advance(c: Capture) {
      when (c.step) {
        0 -> { rows[c.id] = ClipKind.IMAGE.id; writing += c.id; trace += "clip ${c.id} saved" }
        1 -> if (r.nextInt(6) == 0) { // the picture cannot be read: the file work fails, nothing is left
          thumbs.remove(ImageClip.thumbName(c.id)); images.remove(ImageClip.fileName(c.id))
          writing -= c.id; rows.remove(c.id); trace += "clip ${c.id} failed and was deleted"; c.step = 9; return
        } else { thumbs += ImageClip.thumbName(c.id); trace += "clip ${c.id} thumbnail" }
        2 -> { images += ImageClip.fileName(c.id); trace += "clip ${c.id} image moved in" }
        3 -> { writing -= c.id; trace += "clip ${c.id} done" }
      }
      c.step++
    }

    var sweptThisProcess = false
    repeat(300) {
      when (r.nextInt(10)) {
        0, 1 -> if (captures.size < 2) captures += Capture(nextId++).also { trace += "capture ${it.id} starts" }
        2, 3, 4 -> captures.randomOrNull(r)?.let { c -> advance(c); if (c.step > 3) captures.remove(c) }
        5 -> rows.keys.randomOrNull(r)?.let { id -> // delete: the row, then its files (the process may die between)
          if (id in writing) return@let
          rows.remove(id); trace += "delete $id"
          if (r.nextInt(3) != 0) { images.remove(ImageClip.fileName(id)); thumbs.remove(ImageClip.thumbName(id)) }
        }
        6 -> if (r.nextInt(4) == 0) { rows[nextId] = ClipKind.TEXT.id; trace += "text clip ${nextId++}" }
        7 -> if (r.nextInt(3) == 0 || !sweptThisProcess) { sweptThisProcess = true; sweep() }
        8 -> if (r.nextInt(3) == 0) { // the process dies: its captures stop where they were and their marks go
          trace += "process died (captures ${captures.map { it.id to it.step }})"
          captures.clear(); writing.clear(); sweptThisProcess = false
        }
        else -> if (r.nextInt(8) == 0) { rows.clear(); trace += "clear all"; if (r.nextBoolean()) { images.clear(); thumbs.clear() } }
      }
    }
    sweep()
    assertEquals(rows.filterValues { it == ClipKind.IMAGE.id }.keys.filter { it !in writing }.map(ImageClip::fileName).sorted(), images.filter { ImageClip.idOf(it) !in writing }.sorted())
  }

  @Test fun noImageClipOutlivesASweepWithoutItsImage() {
    for (seed in 1..3000) play(seed)
  }

  @Test fun brokenNamesImageRowsWithNoFileThatNoCaptureIsWriting() {
    assertEquals(listOf(2L), ImageClip.broken(listOf(1L, 2L, 3L), listOf("1", "3", "2.png", "notes"), emptySet()))
    assertEquals(emptyList<Long>(), ImageClip.broken(listOf(2L), listOf("1"), setOf(2L)))
    assertEquals(listOf(4L, 5L), ImageClip.broken(listOf(4L, 5L), emptyList(), emptySet()))
  }
}
