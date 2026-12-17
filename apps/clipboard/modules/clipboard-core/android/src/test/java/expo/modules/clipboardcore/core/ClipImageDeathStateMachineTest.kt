package expo.modules.clipboardcore.core

import kotlin.random.Random
import org.junit.Assert.assertEquals
import org.junit.Test

/**
 * State machine of an image clip's row and files when the process dies at any step. ClipStore (SQLite and files, needs Android) is
 * mirrored step for step: a capture saves the row (has_file 1), writes the thumbnail and moves the image in, all inside addId, which holds
 * the store's lock, so no sweep or delete runs between those steps; only a process death can stop a capture part way. A failed move
 * deletes the row. Delete and clear all remove the row and then the files; a full sweep (the first use in each process, then hourly)
 * deletes the rows ImageClip.broken names and the files ImageClip.orphans names. The owner may pin any row in between.
 *
 * The phone also holds legacy image rows from builds before image files (only the other app's address, has_file 0), pinned or not.
 *
 * After every full sweep: every unpinned row saved with a file has its image file, every file has its row, no legacy row and no pinned row
 * was deleted by the sweep (only the owner's delete or clear all removes them).
 */
class ClipImageDeathStateMachineTest {
  private class Row(val hasFile: Boolean, var pinned: Boolean)

  private fun play(seed: Int) {
    val r = Random(seed)
    val trace = ArrayList<String>()
    fun fail(what: String): Nothing = throw AssertionError("seed $seed: $what\n  " + trace.takeLast(14).joinToString("\n  "))

    val rows = sortedMapOf<Long, Row>() // image rows only; text rows play no part in the image sweep
    val images = sortedSetOf<String>() // files/clips
    val thumbs = sortedSetOf<String>() // files/clip-thumbs
    var nextId = 1L
    repeat(r.nextInt(4)) { rows[nextId] = Row(hasFile = false, pinned = r.nextBoolean()); trace += "legacy clip ${nextId++}" }

    fun sweep() {
      val before = rows.toMap()
      val gone = ImageClip.broken(rows.map { (id, row) -> ImageClip.Row(id, row.pinned, row.hasFile) }, images.toList())
      for (id in gone) {
        val row = rows.getValue(id)
        if (!row.hasFile) fail("the sweep deleted legacy clip $id, which never had a file")
        if (row.pinned) fail("the sweep deleted pinned clip $id")
        rows.remove(id)
      }
      gone.forEach { images.remove(ImageClip.fileName(it)); thumbs.remove(ImageClip.thumbName(it)) }
      val live = rows.keys.toSet()
      ImageClip.orphans(images.toList(), live).forEach { images.remove(it) }
      ImageClip.orphans(thumbs.toList(), live).forEach { thumbs.remove(it) }
      trace += "full sweep (deleted $gone)"
      for ((id, row) in before) if ((!row.hasFile || row.pinned) && id !in rows) fail("clip $id is gone after a sweep")
      for ((id, row) in rows) if (row.hasFile && !row.pinned && ImageClip.fileName(id) !in images) fail("image clip $id has no image after a sweep")
      for (name in images) if (ImageClip.idOf(name) !in rows.keys) fail("image $name has no clip after a sweep")
    }

    // One capture under the store's lock: returns false when the process died part way.
    fun capture(): Boolean {
      val id = nextId++
      val dieAt = if (r.nextInt(3) == 0) r.nextInt(3) else 3
      rows[id] = Row(hasFile = true, pinned = false); trace += "clip $id saved"
      if (dieAt == 0) return false
      if (r.nextInt(6) == 0) { // the picture cannot be read: the file work fails, nothing is left
        thumbs.remove(ImageClip.thumbName(id)); images.remove(ImageClip.fileName(id)); rows.remove(id); trace += "clip $id failed and was deleted"
        return true
      }
      thumbs += ImageClip.thumbName(id); trace += "clip $id thumbnail"
      if (dieAt == 1) return false
      images += ImageClip.fileName(id); trace += "clip $id image moved in"
      if (dieAt == 2) return false
      return true
    }

    var sweptThisProcess = false
    repeat(300) {
      when (r.nextInt(10)) {
        0, 1, 2 -> if (!capture()) { trace += "process died during a capture"; sweptThisProcess = false }
        3 -> rows.keys.randomOrNull(r)?.let { id -> rows.getValue(id).pinned = r.nextBoolean(); trace += "pin $id = ${rows.getValue(id).pinned}" }
        4, 5 -> rows.keys.randomOrNull(r)?.let { id -> // delete: the row, then its files (the process may die between)
          rows.remove(id); trace += "delete $id"
          if (r.nextInt(3) != 0) { images.remove(ImageClip.fileName(id)); thumbs.remove(ImageClip.thumbName(id)) }
        }
        6, 7 -> if (r.nextInt(3) == 0 || !sweptThisProcess) { sweptThisProcess = true; sweep() }
        8 -> if (r.nextInt(4) == 0) { trace += "process died"; sweptThisProcess = false }
        else -> if (r.nextInt(8) == 0) { rows.clear(); trace += "clear all"; if (r.nextBoolean()) { images.clear(); thumbs.clear() } }
      }
    }
    sweep()
    assertEquals(
      rows.filter { (_, row) -> row.hasFile && !row.pinned }.keys.map(ImageClip::fileName).sorted(),
      images.filter { n -> rows[ImageClip.idOf(n)]?.let { it.hasFile && !it.pinned } == true }.sorted(),
    )
  }

  @Test fun noImageClipOutlivesASweepWithoutItsImageAndNoPinnedOrLegacyClipIsSwept() {
    for (seed in 1..3000) play(seed)
  }

  @Test fun brokenNamesOnlyUnpinnedRowsSavedWithAFileWhoseFileIsGone() {
    fun row(id: Long, pinned: Boolean = false, hasFile: Boolean = true) = ImageClip.Row(id, pinned, hasFile)
    assertEquals(listOf(2L), ImageClip.broken(listOf(row(1), row(2), row(3)), listOf("1", "3", "2.png", "notes")))
    assertEquals(listOf(4L, 5L), ImageClip.broken(listOf(row(4), row(5)), emptyList()))
    // A pinned row and a legacy row (only the other app's address, never a file) stay.
    assertEquals(emptyList<Long>(), ImageClip.broken(listOf(row(6, pinned = true), row(7, hasFile = false), row(8, pinned = true, hasFile = false)), emptyList()))
  }

  @Test fun filedNamesTheClipsWhoseImageFileIsThere() {
    assertEquals(listOf(3L, 12L), ImageClip.filed(listOf("12", "3", "3.png", "9.png", "notes")))
  }
}
