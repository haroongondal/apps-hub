package expo.modules.inflowcore.android

import android.app.Activity
import android.content.Intent
import android.os.Bundle
import expo.modules.inflowcore.core.InflowPlace
import expo.modules.inflowcore.core.OpenPlaceInbox

/** Not exported: only the home-screen widget's own taps and the to-do reminder's reach it. It notes which part to show and opens Inflow, which shows it once unlocked; no screen of its own. */
class WidgetOpenActivity : Activity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    try {
      OpenPlaceInbox.put(InflowPlace.of(intent.identifier))
      packageManager.getLaunchIntentForPackage(packageName)?.let { startActivity(it.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
    } finally {
      finish()
    }
  }
}
