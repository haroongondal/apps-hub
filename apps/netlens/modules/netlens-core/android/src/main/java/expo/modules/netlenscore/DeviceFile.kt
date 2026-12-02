package expo.modules.netlenscore

import android.content.ContentResolver
import android.net.Uri
import android.provider.DocumentsContract
import java.io.IOException

/**
 * The device file (names, tags, trusted flags) moves only through the system file picker, on the owner's tap: no share sheet,
 * no FileProvider path, no storage permission. The text comes from JS and is written as-is; the read side stops at [MAX_BYTES].
 */
object DeviceFile {
  const val SAVE_REQUEST_CODE = 0x4e46
  const val OPEN_REQUEST_CODE = 0x4e47
  const val MIME = "application/json"
  const val MAX_BYTES = 2_000_000

  /** True once written; on any failure the empty or half-written document the picker made is deleted. */
  fun write(resolver: ContentResolver, uri: Uri, text: String): Boolean = try {
    val out = resolver.openOutputStream(uri, "wt") ?: throw IOException("no stream")
    out.use { it.write(text.toByteArray(Charsets.UTF_8)) }
    true
  } catch (_: Exception) {
    runCatching { DocumentsContract.deleteDocument(resolver, uri) }
    false
  }

  /** The file's text, or null when it cannot be read or is bigger than [MAX_BYTES]. */
  fun read(resolver: ContentResolver, uri: Uri): String? = try {
    resolver.openInputStream(uri)?.use { input ->
      val bytes = input.readNBytes(MAX_BYTES + 1)
      if (bytes.size > MAX_BYTES) null else String(bytes, Charsets.UTF_8)
    }
  } catch (_: Exception) {
    null
  }
}
