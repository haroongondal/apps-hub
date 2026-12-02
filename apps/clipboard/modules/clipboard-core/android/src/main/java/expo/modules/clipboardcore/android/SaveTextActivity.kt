package expo.modules.clipboardcore.android

import android.app.Activity
import android.app.AlertDialog
import android.content.Intent
import android.os.Bundle
import android.widget.Toast
import expo.modules.clipboardcore.core.ClipKind
import expo.modules.clipboardcore.core.SharedText

/**
 * The "Save to Clipboard" and "Pin to Clipboard" entries in the text-selection menu (ACTION_PROCESS_TEXT).
 * Exported, so any app can start it with any text: it only asks. Nothing is saved when it opens; only a tap on Save or Pin saves.
 * The two menu entries open the same sheet and differ only in which button comes first.
 */
class SaveTextActivity : Activity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    setResult(RESULT_CANCELED)
    val prepared = if (intent?.action == Intent.ACTION_PROCESS_TEXT) SharedText.prepare(intent.getCharSequenceExtra(Intent.EXTRA_PROCESS_TEXT)) else null
    if (prepared == null) {
      finish()
      return
    }
    val source = callingPackage
    val pinFirst = intent.component?.className?.endsWith("PinTextActivity") == true
    val hidden = prepared.kind == ClipKind.CODE
    val store = ClipStore.get(this)
    fun save(pin: Boolean) {
      val done = runCatching { store.saveShared(prepared, source, pin) }.getOrDefault(false)
      if (done) ClipStore.onAdded?.invoke()
      Toast.makeText(this, if (!done) "Nothing was saved." else if (pin) "Pinned in Clipboard." else "Saved to Clipboard.", Toast.LENGTH_SHORT).show()
      finish()
    }
    val preview = if (hidden) "This looks like a one-time code, so Clipboard keeps no text for it and drops it after 10 minutes." else prepared.text.orEmpty().let { it.take(PREVIEW_CHARS) + if (it.length > PREVIEW_CHARS) "…" else "" }
    val builder = AlertDialog.Builder(this)
      .setTitle(if (pinFirst) "Pin to Clipboard?" else "Save to Clipboard?")
      .setMessage(preview)
      .setNegativeButton("Cancel") { _, _ -> finish() }
      .setOnCancelListener { finish() }
    if (pinFirst) {
      builder.setPositiveButton("Pin") { _, _ -> save(true) }.setNeutralButton("Save") { _, _ -> save(false) }
    } else {
      builder.setPositiveButton("Save") { _, _ -> save(false) }.setNeutralButton("Pin") { _, _ -> save(true) }
    }
    builder.show()
  }

  private companion object {
    const val PREVIEW_CHARS = 200
  }
}
