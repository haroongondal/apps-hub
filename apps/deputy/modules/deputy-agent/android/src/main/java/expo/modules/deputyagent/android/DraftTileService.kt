package expo.modules.deputyagent.android

import android.app.PendingIntent
import android.content.Intent
import android.os.Build
import android.service.quicksettings.Tile
import android.service.quicksettings.TileService
import expo.modules.deputyagent.core.QuickOpen

/** The "New Deputy task" Quick Settings tile. It only opens Deputy on an empty draft after the phone is unlocked; it never starts a run. */
class DraftTileService : TileService() {
  override fun onStartListening() {
    super.onStartListening()
    // Not a switch: the tile looks the same whatever Deputy is doing.
    qsTile?.apply {
      state = Tile.STATE_INACTIVE
      updateTile()
    }
  }

  override fun onClick() {
    super.onClick()
    // Deputy's screen shows saved tasks and run history, so the phone unlocks first.
    unlockAndRun { open() }
  }

  private fun open() {
    val intent = Intent(this, QuickDraftActivity::class.java).setAction(QuickOpen.ACTION_NEW_DRAFT).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
      startActivityAndCollapse(PendingIntent.getActivity(this, 0, intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT))
    } else {
      @Suppress("DEPRECATION")
      startActivityAndCollapse(intent)
    }
  }
}
