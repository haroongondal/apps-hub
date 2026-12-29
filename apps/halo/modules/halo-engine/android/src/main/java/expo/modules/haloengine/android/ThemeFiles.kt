package expo.modules.haloengine.android

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.DocumentsContract
import expo.modules.haloengine.core.ImportPlan
import expo.modules.haloengine.core.SettingsFile
import expo.modules.haloengine.core.SettingsFileData
import expo.modules.kotlin.activityresult.AppContextActivityResultContract
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.InputStream
import java.time.LocalDate
import java.util.IdentityHashMap

/**
 * Halo's settings and themes as a file, only on the owner's tap and only where they pick in the system file picker: no share sheet,
 * no FileProvider, no permission. The file never holds a link switch on; an import shows what will change and keeps the phone's own
 * link switches.
 */
object ThemeFiles {
  class CreateContract : AppContextActivityResultContract<String, Uri?> {
    override fun createIntent(context: Context, input: String): Intent =
      Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("application/json").putExtra(Intent.EXTRA_TITLE, input)

    override fun parseResult(input: String, resultCode: Int, intent: Intent?): Uri? = if (resultCode == Activity.RESULT_OK) intent?.data else null
  }

  // Many file apps label a .json file as text or as plain bytes, so all three are offered.
  class OpenContract : AppContextActivityResultContract<String, Uri?> {
    override fun createIntent(context: Context, input: String): Intent =
      Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*")
        .putExtra(Intent.EXTRA_MIME_TYPES, arrayOf("application/json", "text/plain", "application/octet-stream"))

    override fun parseResult(input: String, resultCode: Int, intent: Intent?): Uri? = if (resultCode == Activity.RESULT_OK) intent?.data else null
  }

  fun suggestedName(): String = SettingsFile.fileName(LocalDate.now().toString())

  /** What the settings file will hold; null when it would be too big to load again. */
  fun fileBytes(ctx: Context): ByteArray? {
    val s = SettingsStore.load(ctx)
    val photos = s.themes.filter { it.photo && Backgrounds.exists(ctx, it.id) }
      .mapNotNull { t -> runCatching { Backgrounds.file(ctx, t.id).readBytes() }.getOrNull()?.let { t.id to it } }
      .toMap()
    val bytes = SettingsFile.bytes(s, photos, System.currentTimeMillis())
    ProbeLog.log(ctx, "files", "settings file themes=${s.themes.size} photos=${photos.size}${if (bytes == null) " TOO BIG" else ""}")
    return bytes
  }

  /** Writes the file into the document the picker made; on any failure the half-written document is deleted and this returns false. */
  fun export(ctx: Context, uri: Uri, bytes: ByteArray): Boolean = try {
    val out = ctx.contentResolver.openOutputStream(uri, "wt") ?: throw IllegalStateException("no stream")
    out.use { it.write(bytes) }
    ProbeLog.log(ctx, "files", "settings saved")
    true
  } catch (e: Exception) {
    ProbeLog.log(ctx, "files", "settings save FAILED ${e.javaClass.simpleName}")
    runCatching { DocumentsContract.deleteDocument(ctx.contentResolver, uri) }
    false
  }

  sealed class Read {
    class Ok(val file: SettingsFileData, val plan: ImportPlan) : Read()
    object TooBig : Read()
    object NotHalo : Read()
    object Failed : Read()
  }

  /** Reads at most MAX_FILE_BYTES and plans the import against the settings on the phone now; nothing is changed. */
  fun read(ctx: Context, uri: Uri): Read {
    val bytes = try {
      ctx.contentResolver.openInputStream(uri)?.use { it.readAtMost(SettingsFile.MAX_FILE_BYTES) ?: return Read.TooBig } ?: return Read.Failed
    } catch (e: Exception) {
      ProbeLog.log(ctx, "files", "settings read FAILED ${e.javaClass.simpleName}")
      return Read.Failed
    }
    val file = SettingsFile.decode(String(bytes, Charsets.UTF_8)) ?: return Read.NotHalo
    return Read.Ok(file, SettingsFile.plan(SettingsStore.load(ctx), file))
  }

  /**
   * Applies the import whose `shown` lines the person agreed to; false when the settings changed so that it would now do something else. The photos are made
   * first, into files no theme has yet; then the import is planned again and written in one go. A photo that will not decode leaves its theme without one.
   */
  fun apply(ctx: Context, file: SettingsFileData, shown: List<String>): Boolean {
    val made = IdentityHashMap<ByteArray, File>()
    try {
      val first = SettingsFile.plan(SettingsStore.load(ctx), file)
      if (first.changes != shown) return false
      val designs = first.settings.themes.filter { it.design != null }.map { it.id }.toSet()
      for ((id, bytes) in first.photos) runCatching { made[bytes] = Backgrounds.prepare(ctx, bytes, designed = id in designs) }
      val done = SettingsStore.change(ctx) { now ->
        val plan = SettingsFile.plan(now, file)
        if (plan.changes != shown) return@change null
        val stored = plan.photos.filter { (id, bytes) -> made[bytes]?.let { Backgrounds.place(ctx, it, id) } == true }.keys
        plan.settings.copy(themes = plan.settings.themes.map { if (it.id in plan.photos) it.copy(photo = it.id in stored) else it })
      }
      ProbeLog.log(ctx, "files", "settings import ${if (done == null) "refused, changed meanwhile" else "done themes=${done.themes.size}"} photos=${made.size}")
      return done != null
    } finally {
      made.values.forEach { it.delete() }
    }
  }
}

/** Null when there is more than `max` to read. */
internal fun InputStream.readAtMost(max: Int): ByteArray? {
  val out = ByteArrayOutputStream()
  val buf = ByteArray(64 * 1024)
  while (true) {
    val n = read(buf)
    if (n < 0) return out.toByteArray()
    if (out.size() + n > max) return null
    out.write(buf, 0, n)
  }
}
