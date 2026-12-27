package expo.modules.textocr

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.net.Uri
import android.util.Base64
import expo.modules.kotlin.Promise
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.ByteArrayInputStream
import java.io.InputStream
import java.util.concurrent.Executors
import java.util.concurrent.RejectedExecutionException

class TextOcrModule : Module() {
  // A page takes seconds, so it is read on its own thread: Expo's queue also carries every other module's calls, the database among them.
  private val reader = Executors.newSingleThreadExecutor()
  private val context
    get() = requireNotNull(appContext.reactContext) { "React context unavailable" }

  override fun definition() = ModuleDefinition {
    Name("TextOcr")

    AsyncFunction("recognizeBase64") { base64: String, lang: String?, promise: Promise ->
      val bytes by lazy { Base64.decode(base64, Base64.DEFAULT) }
      read(promise, lang) { ByteArrayInputStream(bytes) }
    }

    AsyncFunction("recognizeFile") { uri: String, lang: String?, promise: Promise ->
      read(promise, lang) { context.contentResolver.openInputStream(Uri.parse(uri)) }
    }

    AsyncFunction("copy") { text: String ->
      val clipboard = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
      clipboard.setPrimaryClip(ClipData.newPlainText("text", text))
    }.runOnQueue(Queues.MAIN)

    OnDestroy { reader.shutdown() }
  }

  private fun read(promise: Promise, lang: String?, open: () -> InputStream?) {
    try {
      reader.execute {
        try {
          promise.resolve(recognize(context, lang, open))
        } catch (e: Exception) {
          promise.reject("text_ocr", e.message ?: "Could not read the picture", e)
        } catch (e: OutOfMemoryError) {
          promise.reject("text_ocr", "The picture is too big to read on this phone", e)
        }
      }
    } catch (e: RejectedExecutionException) {
      promise.reject("text_ocr", "The app is closing", e)
    }
  }
}
