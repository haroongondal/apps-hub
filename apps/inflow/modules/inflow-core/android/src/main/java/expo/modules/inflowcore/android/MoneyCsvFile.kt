package expo.modules.inflowcore.android

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.DocumentsContract
import android.util.Log
import expo.modules.kotlin.activityresult.AppContextActivityResultContract

// P4: the money CSV is saved only where the owner picks through the system file picker, like DoctorPdf: no share sheet, no FileProvider path, no permission.
object MoneyCsvFile {
  /**
   * Reads and builds the CSV (`csv`) and writes it to the document the picker already made. False on any failure, reading the
   * ledger included; the empty or half-written document is then deleted.
   */
  fun save(context: Context, uri: Uri, csv: () -> String): Boolean = try {
    val bytes = csv().toByteArray(Charsets.UTF_8)
    val out = context.contentResolver.openOutputStream(uri, "wt") ?: throw IllegalStateException("no stream")
    out.use { it.write(bytes) }
    true
  } catch (e: Exception) {
    Log.w("MoneyCsvFile", "save failed: ${e.javaClass.simpleName}")
    runCatching { DocumentsContract.deleteDocument(context.contentResolver, uri) }
    false
  }

  class CreateContract : AppContextActivityResultContract<String, Uri?> {
    override fun createIntent(context: Context, input: String): Intent =
      Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("text/csv").putExtra(Intent.EXTRA_TITLE, input)

    override fun parseResult(input: String, resultCode: Int, intent: Intent?): Uri? = if (resultCode == Activity.RESULT_OK) intent?.data else null
  }
}
