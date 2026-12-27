package expo.modules.haloengine.android

import android.app.PendingIntent
import android.content.Intent
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings as SystemSettings
import android.service.quicksettings.Tile
import android.service.quicksettings.TileService
import expo.modules.haloengine.core.QuickTile
import expo.modules.haloengine.core.QuickTiles
import expo.modules.haloengine.core.SettingsCodec
import expo.modules.haloengine.core.TileMode
import expo.modules.haloengine.core.TileTap

/**
 * A Quick Settings tile that flips one of Halo's own switches through SettingsStore.write, the same path the app
 * uses, so the service reacts exactly as it does to the app. The decisions are in core/QuickTiles.kt.
 * Exported only to the system: the manifest guards it with BIND_QUICK_SETTINGS_TILE.
 */
abstract class HaloTile(private val tile: QuickTile) : TileService() {
  private fun overlayAllowed() = SystemSettings.canDrawOverlays(this)

  // A settings screen can preview a stopped Halo; that is not on.
  private fun running() = HaloService.running && !Comebacks.stopped(this)

  override fun onTileAdded() {
    super.onTileAdded()
    show()
  }

  override fun onStartListening() {
    super.onStartListening()
    listening += this
    show()
  }

  override fun onStopListening() {
    listening -= this
    super.onStopListening()
  }

  override fun onDestroy() {
    listening -= this
    super.onDestroy()
  }

  override fun onClick() {
    super.onClick()
    when (val tap = QuickTiles.tap(tile, SettingsStore.load(this), overlayAllowed(), running())) {
      is TileTap.Write -> {
        ProbeLog.log(this, "tile", "${tile.name.lowercase()} tap on=${QuickTiles.isOn(tile, tap.settings)}")
        SettingsStore.write(this, SettingsCodec.encode(tap.settings), "tile")
        show()
      }
      TileTap.Start -> Comebacks.startByPerson(this, "tile")
      TileTap.OpenApp -> if (isLocked) unlockAndRun { openApp() } else openApp()
    }
  }

  private fun show() {
    val qs = qsTile ?: return
    val look = QuickTiles.look(tile, SettingsStore.load(this), overlayAllowed(), running())
    qs.label = look.label
    qs.subtitle = look.subtitle
    qs.stateDescription = look.subtitle
    // SETUP shows as inactive, not unavailable: the system drops taps on an unavailable tile, and this tap opens Halo.
    qs.state = if (look.mode == TileMode.ON) Tile.STATE_ACTIVE else Tile.STATE_INACTIVE
    qs.updateTile()
  }

  /** Halo's own launcher activity (an explicit intent); nothing else is started. */
  private fun openApp() {
    val launch = packageManager.getLaunchIntentForPackage(packageName)?.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK) ?: return
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
      startActivityAndCollapse(
        PendingIntent.getActivity(this, 0, launch, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT),
      )
    } else {
      @Suppress("DEPRECATION")
      startActivityAndCollapse(launch)
    }
  }

  companion object {
    // Main thread only. A tile can change only while the panel shows it (TileService.getQsTile); a closed panel asks again when it opens.
    private val listening = mutableSetOf<HaloTile>()

    /** Tiles on screen follow a changed switch, and Halo starting or stopping. Any thread. */
    fun refresh() {
      Handler(Looper.getMainLooper()).post { listening.forEach { it.show() } }
    }
  }
}

class LightsTile : HaloTile(QuickTile.LIGHTS)

class AodTile : HaloTile(QuickTile.AOD)
