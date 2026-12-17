package expo.modules.designmedia.android

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.OpenableColumns
import expo.modules.designmedia.core.DESIGN_MAX_BYTES
import expo.modules.designmedia.core.copyCapped
import expo.modules.designmedia.core.designCopyName
import expo.modules.designmedia.core.designSource
import expo.modules.designmedia.core.fitsOnDisk
import expo.modules.designmedia.core.headOf
import expo.modules.designmedia.core.insidePrivateDirs
import expo.modules.designmedia.core.isDesignIntent
import expo.modules.designmedia.core.isOwnAuthority
import expo.modules.designmedia.core.looksLikeDesign
import expo.modules.designmedia.core.problemOf
import java.io.File
import java.io.FileInputStream
import java.io.IOException

// A design file (.json) another app shares (SEND) or opens (VIEW) with Design Editor. The one file is copied into the
// app's own folder the moment the intent is read, with the same checks as Shares (content:// from another app only,
// never a file of ours, at most 30 MB); nothing is opened until the owner taps Open on the "Open this design?" screen.
object DesignIntake {
  const val EVENT = "onDesign"
  private const val TAKEN = "designeditor.design.taken"
  private const val FOLDER = "shared-design"

  private var pending: Map<String, Any?>? = null

  @Synchronized
  fun capture(context: Context, intent: Intent?) {
    if (intent == null || intent.getBooleanExtra(TAKEN, false)) return
    if (intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0) return
    val data = intent.data
    val type = intent.type ?: data?.let { runCatching { context.contentResolver.getType(it) }.getOrNull() }
    if (!isDesignIntent(intent.action, type)) return
    intent.putExtra(TAKEN, true)
    val stream = intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java) ?: intent.clipData?.takeIf { it.itemCount > 0 }?.getItemAt(0)?.uri
    val own = Shares.ownAuthorities(context)
    val source = designSource(intent.action, data?.toString(), stream?.toString()) {
      isOwnAuthority(it, own, { a -> Shares.ownerOf(context, a) }, context.packageName)
    }
    val root = File(context.filesDir, FOLDER)
    root.deleteRecursively()
    root.mkdirs()
    pending = if (source == null) {
      mapOf("uri" to "", "name" to "", "bytes" to 0L, "problem" to "blocked")
    } else {
      copyOne(context, Uri.parse(source), File(root, designCopyName(System.currentTimeMillis())))
    }
  }

  @Synchronized
  fun hasPending() = pending != null

  @Synchronized
  fun take(context: Context, activityIntent: Intent?): Map<String, Any?>? {
    capture(context, activityIntent)
    return pending.also { pending = null }
  }

  private fun copyOne(context: Context, uri: Uri, target: File): Map<String, Any?> {
    val resolver = context.contentResolver
    var name = ""
    var size = -1L
    try {
      resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use { c ->
        if (!c.moveToFirst()) return@use
        name = c.getString(0).orEmpty()
        size = if (c.isNull(1)) -1L else c.getLong(1)
      }
    } catch (e: Exception) {
      return failed(name, "unreadable")
    }
    if (size > DESIGN_MAX_BYTES) return failed(name, "too_big")
    if (!fitsOnDisk(size, target.parentFile?.usableSpace ?: 0L)) return failed(name, "no_space")
    return try {
      val bytes = (resolver.openFileDescriptor(uri, "r") ?: throw IOException("No stream")).use { fd ->
        if (insidePrivateDirs(Shares.realPath(fd) ?: "", Shares.privateDirs(context))) throw IOException("Private file")
        FileInputStream(fd.fileDescriptor).use { source -> target.outputStream().use { copyCapped(source, it, DESIGN_MAX_BYTES) } }
      }
      if (!looksLikeDesign(headOf(target))) {
        target.delete()
        return failed(name, "not_design")
      }
      mapOf("uri" to Uri.fromFile(target).toString(), "name" to name, "bytes" to bytes, "problem" to null)
    } catch (e: Exception) {
      target.delete()
      failed(name, problemOf(e))
    }
  }

  private fun failed(name: String, problem: String): Map<String, Any?> = mapOf("uri" to "", "name" to name, "bytes" to 0L, "problem" to problem)
}
