package expo.modules.audiochunks.android

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.ParcelFileDescriptor
import android.provider.OpenableColumns
import android.system.Os
import android.widget.Toast
import androidx.core.content.IntentCompat
import expo.modules.audiochunks.core.ShareRules
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.security.SecureRandom

// No UI: copies what was shared, or the PDF opened with Nexus, into the inbox while it still holds the read grant, then
// opens Nexus's Intake screen with only the inbox id. Nothing is added until the user taps Add there.
class ShareActivity : Activity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    val received = intent
    if (savedInstanceState != null || !ShareRules.acceptsAction(received.action)) {
      finish()
      return
    }
    Thread {
      val id = runCatching { ShareInbox.receive(applicationContext, received) }.getOrNull()
      runOnUiThread {
        if (id != null) {
          startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("pdfeditor://share?inbox=$id")).setPackage(packageName).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        } else {
          Toast.makeText(this, "Nexus couldn't take what you shared. Try again.", Toast.LENGTH_LONG).show()
        }
        finish()
      }
    }.start()
  }
}

object ShareInbox {
  fun receive(context: Context, intent: Intent): String {
    val streams = streamsOf(intent)
    val id = ShareRules.inboxId(System.currentTimeMillis(), SecureRandom())
    val dir = File(File(context.filesDir, ShareRules.INBOX_DIR), id)
    check(dir.mkdirs()) { "Could not make the inbox." }
    try {
      val files = JSONArray()
      if (streams.size <= ShareRules.MAX_ITEMS) {
        var budget = ShareRules.MAX_SHARE_BYTES
        val own = OwnStorage(context)
        streams.forEachIndexed { i, uri ->
          val entry = copyOne(context, own, uri, dir, i.toString(), ShareRules.itemCap(budget))
          budget -= entry.optLong("size", 0)
          files.put(entry)
        }
      }
      val manifest = JSONObject()
        .put("v", 1)
        .put("createdAt", System.currentTimeMillis())
        .put("text", textExtra(intent, Intent.EXTRA_TEXT, ShareRules.MAX_TEXT + 1) ?: JSONObject.NULL)
        .put("subject", textExtra(intent, Intent.EXTRA_SUBJECT, ShareRules.MAX_SUBJECT) ?: JSONObject.NULL)
        .put("count", streams.size)
        .put("files", files)
      val tmp = File(dir, "inbox.json.tmp")
      tmp.writeText(manifest.toString())
      check(tmp.renameTo(File(dir, "inbox.json"))) { "Could not save the inbox." }
      return id
    } catch (e: Exception) {
      dir.deleteRecursively()
      throw e
    }
  }

  private fun textExtra(intent: Intent, key: String, max: Int): String? =
    if (ShareRules.readsText(intent.action)) ShareRules.truncate(intent.getCharSequenceExtra(key), max) else null

  private fun streamsOf(intent: Intent): List<Uri> =
    ShareRules.streams(
      intent.action,
      single = { IntentCompat.getParcelableExtra(intent, Intent.EXTRA_STREAM, Uri::class.java) },
      multiple = { IntentCompat.getParcelableArrayListExtra(intent, Intent.EXTRA_STREAM, Uri::class.java) },
      data = { intent.data },
    )

  private fun copyOne(context: Context, own: OwnStorage, uri: Uri, dir: File, name: String, cap: Long): JSONObject {
    val entry = JSONObject().put("file", JSONObject.NULL).put("name", "Shared file").put("mime", "").put("sniffed", "unknown").put("size", 0).put("refused", JSONObject.NULL)
    if (!own.allows(uri, null)) return entry.put("refused", "not-allowed")
    val out = File(dir, name)
    try {
      val resolver = context.contentResolver
      entry.put("mime", resolver.getType(uri) ?: "")
      entry.put("name", ShareRules.displayName(nameOf(context, uri)))
      // The same call openInputStream makes, kept open so the bytes copied come from the descriptor whose path was checked.
      var reported: Long? = null
      val size = resolver.openAssetFileDescriptor(uri, "r")?.use { afd ->
        if (!own.allows(uri, realPath(afd.parcelFileDescriptor))) return entry.put("refused", "not-allowed")
        reported = afd.length.takeIf { it >= 0 } ?: sizeOf(context, uri)
        afd.createInputStream().use { input -> FileOutputStream(out).use { ShareRules.copyCapped(input, it, cap) } }
      } ?: return entry.put("refused", "unreadable")
      if (size < 0) {
        out.delete()
        return entry.put("refused", ShareRules.tooBigReason(cap, reported))
      }
      val head = ByteArray(ShareRules.HEAD_BYTES)
      val read = FileInputStream(out).use { it.read(head) }
      return entry.put("file", name).put("size", size).put("sniffed", ShareRules.sniff(head.copyOf(maxOf(read, 0))))
    } catch (e: Exception) {
      out.delete()
      return entry.put("refused", "unreadable")
    }
  }

  private fun nameOf(context: Context, uri: Uri): String? =
    runCatching {
      context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c ->
        if (c.moveToFirst() && !c.isNull(0)) c.getString(0) else null
      }
    }.getOrNull() ?: uri.lastPathSegment

  // The size the sending app reports, when the descriptor has none; only used to word a refusal.
  private fun sizeOf(context: Context, uri: Uri): Long? =
    runCatching {
      context.contentResolver.query(uri, arrayOf(OpenableColumns.SIZE), null, null, null)?.use { c ->
        if (c.moveToFirst() && !c.isNull(0)) c.getLong(0) else null
      }
    }.getOrNull()

  private fun realPath(fd: ParcelFileDescriptor): String? = runCatching { Os.readlink("/proc/self/fd/${fd.fd}") }.getOrNull()

  private class OwnStorage(private val context: Context) {
    private val pm = context.packageManager
    private val pkg = context.packageName

    private val authorities: List<String> by lazy {
      val flags = PackageManager.GET_PROVIDERS or PackageManager.MATCH_DISABLED_COMPONENTS
      val info = if (Build.VERSION.SDK_INT >= 33) {
        pm.getPackageInfo(pkg, PackageManager.PackageInfoFlags.of(flags.toLong()))
      } else {
        @Suppress("DEPRECATION")
        pm.getPackageInfo(pkg, flags)
      }
      info.providers.orEmpty().flatMap { it.authority.orEmpty().split(';') }
    }

    private val dirs: List<String> by lazy {
      listOf(context.dataDir, context.filesDir, context.cacheDir, context.noBackupFilesDir, context.codeCacheDir,
        context.createDeviceProtectedStorageContext().dataDir, File("/data/data", pkg))
        .flatMap { listOf(it.absolutePath, runCatching { it.canonicalPath }.getOrNull()) }
        .filterNotNull()
    }

    fun allows(uri: Uri, realPath: String?): Boolean {
      val authority = uri.authority
      @Suppress("DEPRECATION")
      val resolved = authority?.let { runCatching { pm.resolveContentProvider(it, 0)?.packageName }.getOrNull() }
      return ShareRules.sourceAllowed(uri.scheme, authority, uri.host, authorities, pkg, resolved, realPath, dirs)
    }
  }
}
