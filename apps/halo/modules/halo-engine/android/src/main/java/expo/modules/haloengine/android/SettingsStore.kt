package expo.modules.haloengine.android

import android.content.Context
import expo.modules.haloengine.core.Settings
import expo.modules.haloengine.core.SettingsCodec
import expo.modules.haloengine.core.serviceWanted
import expo.modules.haloengine.core.turnsOn

/** The settings document lives as normalised JSON in SharedPreferences "halo" key "settings". */
object SettingsStore {
  private const val FILE = "halo"
  private const val KEY = "settings"

  fun read(ctx: Context): String = SettingsCodec.encode(load(ctx))

  fun load(ctx: Context): Settings =
    SettingsCodec.decode(ctx.getSharedPreferences(FILE, Context.MODE_PRIVATE).getString(KEY, null) ?: "{}")

  /** Decode, encode, store, then tell a running service. The app and the Quick Settings tiles both write here; path names the caller in the probe log. */
  fun write(ctx: Context, json: String, path: String = "settings") {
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

  /** Boot, update and app-open starts only bring the service up when something needs it, so its notification never flashes. */
  fun serviceWanted(ctx: Context): Boolean = load(ctx).serviceWanted
}
