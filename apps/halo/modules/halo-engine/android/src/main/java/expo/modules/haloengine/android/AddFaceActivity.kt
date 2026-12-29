package expo.modules.haloengine.android

import android.app.Activity
import android.content.Intent
import android.graphics.Bitmap
import android.net.Uri
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.util.TypedValue
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.widget.Button
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import expo.modules.haloengine.applink.AppLinkActivityCaller
import expo.modules.haloengine.core.FaceFile
import expo.modules.haloengine.core.SettingsFile
import java.util.concurrent.Executors

/**
 * com.haroon.halo.action.ADD_FACE. Order of events: the caller must be a same-key app that used startActivityForResult, the one file it
 * granted must be its own and read as a face, then this screen shows the face. It becomes a theme only on a tap on Add or Add and use.
 */
class AddFaceActivity : Activity() {
  private val worker = Executors.newSingleThreadExecutor()
  private val main = Handler(Looper.getMainLooper())

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    if (!AppLinkActivityCaller.allowed(this)) return end("cancelled", "cancelled")
    answer(RESULT_CANCELED, "cancelled", "cancelled") // any way out but Add answers "cancelled"
    val uri = granted() ?: return end("failed", "refused")
    worker.execute {
      val read = runCatching {
        val bytes = contentResolver.openInputStream(uri)!!.use { it.readAtMost(FaceFile.MAX_BYTES) }!!
        val face = FaceFile.decode(String(bytes, Charsets.UTF_8))!!
        val h = dp(360)
        face to FacePreview.renderNew(this, face, (h.toLong() * face.design.w / face.design.h).toInt().coerceIn(dp(80), dp(300)), h)
      }.getOrNull()
      ProbeLog.log(this, "files", if (read == null) "face refused" else "face shown")
      main.post { if (!isDestroyed) if (read == null) end("failed", "refused") else show(read.first, read.second) }
    }
  }

  /** The one file that came with the intent, when it is the calling app's own; ADD_FACE has no extras. */
  private fun granted(): Uri? = runCatching {
    val uri = intent.clipData?.takeIf { it.itemCount == 1 }?.getItemAt(0)?.uri ?: return null
    val mine = FaceFile.mayRead(uri.scheme, uri.authority, callingPackage) { packageManager.resolveContentProvider(it, 0)?.packageName }
    uri.takeIf { mine && intent.extras?.isEmpty != false }
  }.getOrNull()

  override fun onDestroy() {
    worker.shutdown() // a save that has begun still ends
    super.onDestroy()
  }

  private fun show(face: FaceFile.Face, picture: Bitmap) {
    val settings = SettingsStore.load(this)
    val full = settings.themes.size >= SettingsFile.MAX_THEMES
    val column = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      setPadding(dp(24), dp(24), dp(24), dp(24))
      addView(text("Add this face to Halo?", 22f))
      addView(text("${face.name}, from ${callerLabel()}", 16f, top = 4))
      addView(ImageView(this@AddFaceActivity).apply {
        setImageBitmap(picture)
        contentDescription = "Preview of ${face.name}"
      }, LinearLayout.LayoutParams(picture.width, picture.height).apply { topMargin = dp(16) })
      val note = if (full) "Halo keeps at most ${SettingsFile.MAX_THEMES} themes. Delete one under Screen, then send the face again." else FaceFile.note(settings)
      note?.let { addView(text(it, 14f, top = 12)) }
      addView(LinearLayout(this@AddFaceActivity).apply {
        addView(button(if (full) "Close" else "Cancel").apply { setOnClickListener { finish() } })
        if (!full) {
          addView(button("Add").apply { setOnClickListener { save(face, use = false) } })
          addView(button("Add and use").apply { setOnClickListener { save(face, use = true) } })
        }
      }, LinearLayout.LayoutParams(WRAP_CONTENT, WRAP_CONTENT).apply { topMargin = dp(16) })
    }
    setContentView(ScrollView(this).apply { fitsSystemWindows = true; addView(column) })
  }

  private var saving = false

  private fun save(face: FaceFile.Face, use: Boolean) {
    if (saving) return
    saving = true
    worker.execute {
      val saved = runCatching { SettingsStore.addFace(this, face, use) }.isSuccess
      ProbeLog.log(this, "files", if (saved) "face added" else "face save FAILED")
      main.post {
        saving = false
        if (isDestroyed) return@post
        if (!saved) return@post Toast.makeText(this, "Halo could not save this face. Try again.", Toast.LENGTH_LONG).show()
        answer(RESULT_OK, "done", "added")
        finish()
      }
    }
  }

  private fun end(status: String, code: String) {
    answer(RESULT_CANCELED, status, code)
    finish()
  }

  private fun answer(result: Int, status: String, code: String) = setResult(result, Intent().putExtra("status", status).putExtra("code", code))

  private fun callerLabel(): String = runCatching { packageManager.getApplicationLabel(packageManager.getApplicationInfo(callingPackage!!, 0)).toString() }
    .getOrNull()?.takeIf { it.isNotBlank() } ?: "another of your apps"

  private fun dp(v: Int) = (v * resources.displayMetrics.density).toInt()

  private fun button(label: String) = Button(this).apply { text = label; isAllCaps = false }

  private fun text(s: String, sp: Float, top: Int = 0) = TextView(this).apply {
    text = s
    setTextSize(TypedValue.COMPLEX_UNIT_SP, sp)
    setPadding(0, dp(top), 0, 0)
  }
}
