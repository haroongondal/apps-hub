package expo.modules.designmedia.android

import android.content.ClipboardManager
import android.content.Context
import android.media.AudioAttributes
import android.media.MediaPlayer
import expo.modules.designmedia.core.SongHost

// Free songs' Play button: streams the same Freesound preview Add would download, only on the owner's tap, one song at
// a time, and stops when the app leaves the screen. Nothing is saved; the address is checked before the player sees it.
object SongPreview {
  const val EVENT = "onSongPreview"

  private var player: MediaPlayer? = null
  private var current: String? = null
  var listener: ((String, Map<String, Any?>) -> Unit)? = null

  private fun tell(id: String, state: String) = listener?.invoke(EVENT, mapOf("id" to id, "state" to state))

  // Main thread only (the module runs it on Queues.MAIN), so the callbacks and stop() never race.
  fun play(id: String, url: String) {
    stop()
    require(SongHost.allowed(url)) { "This song can't be played." }
    val p = MediaPlayer()
    player = p
    current = id
    p.setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build())
    p.setOnPreparedListener { if (player === it) { it.start(); tell(id, "playing") } }
    p.setOnCompletionListener { if (player === it) { stop(quiet = true); tell(id, "ended") } }
    p.setOnErrorListener { mp, _, _ -> if (player === mp) { stop(quiet = true); tell(id, "error") }; true }
    try {
      p.setDataSource(url)
      p.prepareAsync()
      tell(id, "loading")
    } catch (e: Exception) {
      stop(quiet = true)
      throw e
    }
  }

  fun stop(quiet: Boolean = false) {
    val p = player ?: return
    val id = current
    player = null
    current = null
    runCatching { p.reset() }
    p.release()
    if (id != null && !quiet) tell(id, "stopped")
  }

  // The key field's Paste button: reads the clipboard only on that tap, and returns short plain text or null.
  fun paste(ctx: Context): String? {
    val cm = ctx.getSystemService(ClipboardManager::class.java) ?: return null
    val clip = cm.primaryClip ?: return null
    if (clip.itemCount == 0) return null
    return SongHost.pasteText(clip.getItemAt(0).coerceToText(ctx))
  }
}
