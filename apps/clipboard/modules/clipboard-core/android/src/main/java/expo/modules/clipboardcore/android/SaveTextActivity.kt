package expo.modules.clipboardcore.android

import android.app.Activity
import android.app.AlertDialog
import android.content.Intent
import android.os.Bundle
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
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
    val store = ClipStore.get(this)
    // Paused or a never-save app: say so and save nothing (the store refuses too, so a tap could not save either).
    store.refusal(source)?.let {
      Toast.makeText(this, it, Toast.LENGTH_LONG).show()
      finish()
      return
    }
    fun save(pin: Boolean) {
      val done = runCatching { store.saveShared(prepared, source, pin) }.getOrDefault(SharedText.Outcome.NOTHING)
      if (done == SharedText.Outcome.SAVED || done == SharedText.Outcome.PINNED) ClipStore.onAdded?.invoke()
      Toast.makeText(this, SharedText.toast(done), Toast.LENGTH_SHORT).show()
      finish()
    }
    // The whole capped text, scrollable: what the owner reads is exactly what a tap saves.
    val body = TextView(this).apply {
      text = SharedText.preview(prepared)
      setTextIsSelectable(false)
      val pad = (16 * resources.displayMetrics.density).toInt()
      setPadding(pad, pad / 2, pad, 0)
    }
    val scroll = ScrollView(this).apply { addView(body) }
    val builder = AlertDialog.Builder(this)
      .setTitle(if (pinFirst) "Pin to Clipboard?" else "Save to Clipboard?")
      .setView(scroll)
      .setNegativeButton("Cancel") { _, _ -> finish() }
      .setOnCancelListener { finish() }
    if (pinFirst) {
      builder.setPositiveButton("Pin") { _, _ -> save(true) }.setNeutralButton("Save") { _, _ -> save(false) }
    } else {
      builder.setPositiveButton("Save") { _, _ -> save(false) }.setNeutralButton("Pin") { _, _ -> save(true) }
    }
    builder.show()
  }

}
