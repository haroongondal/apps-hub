package expo.modules.haloengine.android

import android.content.Context
import expo.modules.haloengine.core.FaceFile
import expo.modules.haloengine.core.Settings
import expo.modules.haloengine.core.SettingsCodec
import expo.modules.haloengine.core.Theme
import expo.modules.haloengine.core.serviceWanted
import expo.modules.haloengine.core.turnsOn

/** The settings document lives as normalised JSON in SharedPreferences "halo" key "settings". */
object SettingsStore {
  private const val FILE = "halo"
  private const val KEY = "settings"

  fun read(ctx: Context): String = SettingsCodec.encode(load(ctx))

  fun load(ctx: Context): Settings =
    SettingsCodec.decode(ctx.getSharedPreferences(FILE, Context.MODE_PRIVATE).getString(KEY, null) ?: "{}")

  /**
   * The one way to change what is stored: `next` gets the settings of this moment and gives the new ones, or null to leave them, and no other change can
   * come in between. Keep slow work (pictures) outside it. path names the caller in the probe log.
   */
  @Synchronized
  fun change(ctx: Context, path: String = "settings", next: (Settings) -> Settings?): Settings? =
    next(load(ctx))?.also { write(ctx, SettingsCodec.encode(it), path) }

  /** Decode, encode, store, then tell a running service. Callers hold the lock. */
  private fun write(ctx: Context, json: String, path: String = "settings") {
    val s = SettingsCodec.decode(json)
    if (s.turnsOn(load(ctx))) Comebacks.byPerson(ctx)
    ctx.getSharedPreferences(FILE, Context.MODE_PRIVATE).edit().putString(KEY, SettingsCodec.encode(s)).apply()
    HaloService.applySettings(s)
    NotifyFlash.settingsChanged()
    Links.settingsChanged(ctx)
    HaloTile.refresh()
    // Switching something on from the app starts the service; switching everything off is handled by the service itself.
    if (s.serviceWanted && !HaloService.running && !Comebacks.stopped(ctx)) HaloService.start(ctx, HaloService.MEDIA_PLAYBACK, path)
  }

  // The face added since the app last read the settings, and whether it was put in use.
  private var unseen: Pair<Theme, Boolean>? = null

  /** The app reads again when this is called; it may be open beside the app that sent the face. */
  @Volatile var onFaceAdded: (() -> Unit)? = null

  /** A face from Design Editor as a new theme, its picture first. Throws when the picture cannot be stored or Halo has its most themes. */
  fun addFace(ctx: Context, face: FaceFile.Face, use: Boolean) {
    val picture = Backgrounds.prepare(ctx, face.picture, designed = true)
    try {
      synchronized(this) {
        val (next, id) = requireNotNull(FaceFile.add(load(ctx), face, use)) { "Too many themes" }
        check(Backgrounds.place(ctx, picture, id)) { "Could not store the picture" }
        write(ctx, SettingsCodec.encode(next), "face")
        unseen = next.themes.last() to use
      }
    } finally {
      picture.delete()
    }
    onFaceAdded?.invoke()
  }

  @Synchronized
  fun readForApp(ctx: Context): String = read(ctx).also { unseen = null }

  /** What the app writes is all it knew when it last read; a face added since is not lost by it. */
  @Synchronized
  fun writeFromApp(ctx: Context, json: String) {
    write(ctx, unseen?.let { (face, use) -> SettingsCodec.encode(FaceFile.keep(SettingsCodec.decode(json), face, use)) } ?: json)
  }

  /** Boot, update and app-open starts only bring the service up when something needs it, so its notification never flashes. */
  fun serviceWanted(ctx: Context): Boolean = load(ctx).serviceWanted
}
