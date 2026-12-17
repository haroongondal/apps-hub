package expo.modules.haloengine.android

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.DocumentsContract
import expo.modules.haloengine.core.ImportPlan
import expo.modules.haloengine.core.SettingsCodec
import expo.modules.haloengine.core.SettingsFile
import expo.modules.haloengine.core.SettingsFileData
import expo.modules.kotlin.activityresult.AppContextActivityResultContract
import java.io.ByteArrayOutputStream
import java.time.LocalDate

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

  /** Writes the file into the document the picker made; on any failure the half-written document is deleted and this returns false. */
  fun export(ctx: Context, uri: Uri): Boolean = try {
    val s = SettingsStore.load(ctx)
    val photos = s.themes.filter { it.photo && Backgrounds.exists(ctx, it.id) }
      .mapNotNull { t -> runCatching { Backgrounds.file(ctx, t.id).readBytes() }.getOrNull()?.let { t.id to it } }
      .toMap()
    val bytes = SettingsFile.encode(s, photos, System.currentTimeMillis()).toByteArray(Charsets.UTF_8)
    val out = ctx.contentResolver.openOutputStream(uri, "wt") ?: throw IllegalStateException("no stream")
    out.use { it.write(bytes) }
    ProbeLog.log(ctx, "files", "settings saved themes=${s.themes.size} photos=${photos.size}")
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
      ctx.contentResolver.openInputStream(uri)?.use { input ->
        val out = ByteArrayOutputStream()
        val buf = ByteArray(64 * 1024)
        while (true) {
          val n = input.read(buf)
          if (n < 0) break
          if (out.size() + n > SettingsFile.MAX_FILE_BYTES) return Read.TooBig
          out.write(buf, 0, n)
        }
        out.toByteArray()
      } ?: return Read.Failed
    } catch (e: Exception) {
      ProbeLog.log(ctx, "files", "settings read FAILED ${e.javaClass.simpleName}")
      return Read.Failed
    }
    val file = SettingsFile.decode(String(bytes, Charsets.UTF_8)) ?: return Read.NotHalo
    return Read.Ok(file, SettingsFile.plan(SettingsStore.load(ctx), file))
  }

  /**
   * Photos first, then the settings, so no theme points at a photo that is not there; a photo that will not decode leaves its
   * theme without one. Returns the number of photos stored.
   */
  fun apply(ctx: Context, plan: ImportPlan): Int {
    val stored = plan.photos.filter { (id, bytes) -> runCatching { Backgrounds.saveBytes(ctx, id, bytes) }.isSuccess }.keys
    val themes = plan.settings.themes.map { if (it.id in plan.photos) it.copy(photo = it.id in stored) else it }
    SettingsStore.write(ctx, SettingsCodec.encode(plan.settings.copy(themes = themes)))
    ProbeLog.log(ctx, "files", "settings imported themes=${themes.size} photos=${stored.size}")
    return stored.size
  }
}
