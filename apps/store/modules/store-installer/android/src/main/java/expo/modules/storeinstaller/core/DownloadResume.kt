package expo.modules.storeinstaller

/** Pure decisions for resuming a download. No Android imports, so the JVM test harness runs them. */
object DownloadResume {
  /** A partial file older than this is not trusted; the next download starts again at 0. */
  const val STALE_MS = 7L * 24 * 60 * 60 * 1000

  /** Where to ask the server to continue from: the length of a kept partial file, or 0 for a full download. */
  fun startOffset(partLength: Long, partAgeMs: Long): Long =
    if (partLength > 0 && partAgeMs in 0..STALE_MS) partLength else 0L

  sealed class Reply {
    /** 206 for the offset asked: keep the partial file and append. `total` is the whole file size, or -1. */
    data class Append(val total: Long) : Reply()

    /** 200: the server sent the whole file. Overwrite the partial file. `total` is the size, or -1. */
    data class Restart(val total: Long) : Reply()

    /** 416: the partial file no longer fits the file on the server. Delete it and ask again with no Range. */
    object DropAndRetry : Reply()

    /** `dropPart`: the partial file cannot be trusted, so delete it before giving up. */
    data class Fail(val message: String, val dropPart: Boolean = false) : Reply()
  }

  /**
   * What to do with the server's answer. `offset` is what was asked (0 means no Range header was sent).
   * Works against a server that ignores Range (answers 200) as well as one that honours it (206).
   */
  fun reply(code: Int, offset: Long, contentRange: String?, contentLength: Long): Reply = when {
    code == 206 && offset > 0 -> {
      val range = parseContentRange(contentRange)
      if (range == null || range.start != offset) Reply.Fail("Download failed: the server sent the wrong part of the file.", dropPart = true)
      else Reply.Append(range.total ?: if (contentLength >= 0) offset + contentLength else -1L)
    }
    code == 200 -> Reply.Restart(contentLength)
    code == 416 && offset > 0 -> Reply.DropAndRetry
    else -> Reply.Fail("Download failed: the server answered HTTP $code.")
  }

  /**
   * A file written this recently may belong to another app's download running now (each read gives up after 60 s, so a live
   * one is written to well within this), or to one that finished and waits for the owner's tap. Cleanup leaves it alone.
   */
  const val BUSY_MS = 30L * 60 * 1000

  /**
   * Names of `.part` files to delete: the current release's one when it is stale, and any other that is not busy.
   * Deleting another download's part while it runs makes that download fail at the end ("Could not save the download").
   */
  fun partsToDelete(files: List<Pair<String, Long>>, currentPartName: String): List<String> =
    files.filter { (name, ageMs) ->
      name.endsWith(".part") && if (name == currentPartName) ageMs !in 0..STALE_MS else !isBusy(ageMs)
    }.map { it.first }

  /** After an install succeeds: the installed file, and every other file that is not busy (see [BUSY_MS]). */
  fun filesToClearAfterInstall(files: List<Pair<String, Long>>, installedName: String?): List<String> =
    files.filter { (name, ageMs) -> name == installedName || !isBusy(ageMs) }.map { it.first }

  /** Whether a file last written `ageMs` ago may belong to a download in progress; a time in the future is not trusted. */
  fun isBusy(ageMs: Long): Boolean = ageMs in 0 until BUSY_MS

  /**
   * How a download starts. `markPartBusy`: a kept part older than [BUSY_MS] is about to be resumed, but its first new
   * write can be up to 75 s away (connect and read timeouts), so the caller sets its time to now first; otherwise another
   * app's download starting in that gap deletes it. A kept finished file is marked the same way before its checks and install.
   */
  data class Start(val offset: Long, val markPartBusy: Boolean)

  fun start(partLength: Long, partAgeMs: Long): Start = startOffset(partLength, partAgeMs).let { Start(it, it > 0) }

  data class ContentRange(val start: Long, val end: Long, val total: Long?)

  // Reads "bytes 100-199/200" or one with an unknown total (a star after the slash); null for anything else.
  fun parseContentRange(header: String?): ContentRange? {
    val m = Regex("""^bytes (\d+)-(\d+)/(\d+|\*)$""").matchEntire(header?.trim().orEmpty()) ?: return null
    val start = m.groupValues[1].toLongOrNull() ?: return null
    val end = m.groupValues[2].toLongOrNull() ?: return null
    if (end < start) return null
    return ContentRange(start, end, m.groupValues[3].toLongOrNull())
  }
}
