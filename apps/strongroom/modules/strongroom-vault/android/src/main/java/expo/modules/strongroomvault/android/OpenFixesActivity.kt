package expo.modules.strongroomvault.android

import android.app.Activity
import android.os.Bundle

/**
 * Where a tap on the reminder lands. Not exported and with no screen: it notes the tap and opens Strongroom the way its icon does, so the unlock
 * comes first and no other app can ask for the list.
 */
class OpenFixesActivity : Activity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    FixReminders.tap.note()
    packageManager.getLaunchIntentForPackage(packageName)?.let(::startActivity)
    finish()
  }
}
