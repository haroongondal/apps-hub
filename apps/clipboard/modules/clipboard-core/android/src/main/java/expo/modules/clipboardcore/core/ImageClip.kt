package expo.modules.clipboardcore.core

import java.io.InputStream

/** Decisions about an image clip's saved bytes. Pure, so the JVM tests cover them; the file work is in ClipStore. */
object ImageClip {
  /** The most bytes one image clip may hold (DESIGN.md: 25 MB). A larger image is not saved and gets no row. */
  const val MAX_BYTES = 25L * 1024 * 1024

  /** Longest side of the row thumbnail, in pixels. */
  const val THUMB_PX = 160

  /** Folder under files/ that holds the image bytes, one file named by the clip id. The only folder the image FileProvider serves. */
  const val DIR = "clips"

  /** Folder under files/ for the row thumbnails. Not served by any provider. */
  const val THUMB_DIR = "clip-thumbs"

  /** The image FileProvider's authority (not exported). */
  const val AUTHORITY = "com.haroon.clipboard.clipimages"

  /** What the image FileProvider's path file serves. */
  const val PATH_NAME = "clips"
  const val PATH_VALUE = "clips/"

  /** The type from the first bytes, only for PNG, JPEG and WebP; the declared MIME type is not trusted. Null for anything else. */
  fun sniff(head: ByteArray): String? {
    fun at(i: Int, vararg b: Int) = head.size >= i + b.size && b.indices.all { head[i + it] == b[it].toByte() }
    return when {
      at(0, 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A) -> "image/png"
      at(0, 0xFF, 0xD8, 0xFF) -> "image/jpeg"
      at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50) -> "image/webp"
      else -> null
    }
  }

  /** True when [size] bytes may be kept: not empty and not over [MAX_BYTES]. */
  fun sizeAllowed(size: Long): Boolean = size in 1..MAX_BYTES

  /** The type to store when the bytes are an allowed size and a real PNG, JPEG or WebP; null means save nothing. */
  fun accept(size: Long, head: ByteArray): String? = if (sizeAllowed(size)) sniff(head) else null

  /** Both streams hold the same bytes. The caller passes buffered streams and has compared the sizes. */
  fun sameBytes(a: InputStream, b: InputStream): Boolean {
    while (true) {
      val x = a.read()
      if (x != b.read()) return false
      if (x < 0) return true
    }
  }

  fun fileName(id: Long): String = id.toString()

  fun thumbName(id: Long): String = "$id.png"

  /** The clip id a file in the image folder belongs to, or null when the name is not one of ours. */
  fun idOf(name: String): Long? = name.removeSuffix(".png").takeIf { it.isNotEmpty() && it.all(Char::isDigit) }?.toLongOrNull()

  /** The files in [names] whose clip no longer exists, which a sweep deletes (a crash or a failed delete can leave them). */
  fun orphans(names: List<String>, liveIds: Set<Long>): List<String> = names.filter { n -> idOf(n)?.let { it !in liveIds } ?: true }

  /**
   * An image row as the sweep reads it. [hasFile]: saved by a build that keeps the picture in [DIR] (ClipSchema version 3, or found there
   * when the database was upgraded). A row without it is from a build that kept only the other app's address and never had a file.
   */
  data class Row(val id: Long, val pinned: Boolean, val hasFile: Boolean)

  /**
   * The image rows in [rows] whose saved image is gone from [fileNames] (the image folder), which a sweep deletes: a process that died
   * after it saved the row and before it moved the file in leaves a row that shows nothing and cannot be put back. A pinned row is never
   * named (the owner kept it), and neither is a legacy row that never had a file. A capture saves its row and moves its file in under the
   * store's lock, and the sweep takes the same lock, so a row whose file is still coming is never seen here.
   */
  fun broken(rows: Collection<Row>, fileNames: Collection<String>): List<Long> {
    val present = fileNames.filter { !it.endsWith(".png") }.mapNotNull(::idOf).toSet()
    return rows.filter { it.hasFile && !it.pinned && it.id !in present }.map { it.id }
  }

  /** The clip ids whose image file is in [fileNames] (thumbnails excluded): the rows an upgrade marks as having a file. */
  fun filed(fileNames: Collection<String>): List<Long> = fileNames.filter { !it.endsWith(".png") }.mapNotNull(::idOf).sorted()

  /** The link provider's authority; Clipboard never reads its own providers. */
  const val LINK_AUTHORITY = "com.haroon.clipboard.applink"

  /** The app id every provider of ours is named under (ours, and the ones libraries merge in such as expo-file-system's, which serves all of files/). */
  const val OWN_PREFIX = "com.haroon.clipboard"

  /**
   * A clip from our own providers is never saved again: putting an image back on the clipboard must not create a new clip. Android's resolver
   * strips a "<user>@" prefix and opens the provider behind it, so the check is on the authority without it, and covers every name of ours.
   */
  fun isOwnUri(authority: String?): Boolean {
    val bare = authority?.substringAfterLast('@') ?: return false
    return bare == AUTHORITY || bare == LINK_AUTHORITY || bare == OWN_PREFIX || bare.startsWith("$OWN_PREFIX.")
  }

  /** Bytes checked for the image magic before the rest is read. */
  const val HEAD_BYTES = 16

  /** The whole read of another app's image may take this long; then the stream is closed and nothing is saved. */
  const val TIMEOUT_MS = 5_000L

  /** Folder under files/ for a download in progress; not served by any provider. */
  const val TMP_DIR = "clip-tmp"

  /** Only a content:// address with an authority, and not one of our own, is opened. */
  fun uriAllowed(scheme: String?, authority: String?): Boolean =
    scheme == "content" && !authority?.substringAfterLast('@').isNullOrEmpty() && !isOwnUri(authority)

  fun timedOut(startMs: Long, nowMs: Long): Boolean = nowMs - startMs >= TIMEOUT_MS

  /** A leftover temp file (a crash or a stuck read) is swept once it is a minute old, long after the 5 s limit. */
  fun staleTemp(modifiedMs: Long, nowMs: Long): Boolean = nowMs - modifiedMs >= 60_000L

  /** Thumbnail size keeping the aspect ratio, longest side at most [THUMB_PX], never zero. */
  fun thumbSize(width: Int, height: Int): Pair<Int, Int> {
    if (width <= 0 || height <= 0) return 1 to 1
    val longest = maxOf(width, height)
    if (longest <= THUMB_PX) return width to height
    return maxOf(1, width * THUMB_PX / longest) to maxOf(1, height * THUMB_PX / longest)
  }
}
