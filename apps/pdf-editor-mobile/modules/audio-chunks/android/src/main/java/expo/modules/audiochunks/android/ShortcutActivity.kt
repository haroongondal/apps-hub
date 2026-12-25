package expo.modules.audiochunks.android

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import expo.modules.audiochunks.core.ShortcutLinks

// Trampoline for the launcher shortcuts and the home-screen widget's buttons. Android starts a static shortcut with CLEAR_TASK; landing here, in a task of
// its own, keeps that away from Nexus's task, so a voice note or meeting being recorded is not torn down. It forwards
// only one of the fixed links to MainActivity (NEW_TASK | SINGLE_TOP, never CLEAR_TASK) and finishes. Nothing
// records or saves here; the screen it opens waits for the owner's tap.
class ShortcutActivity : Activity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    try {
      val link = ShortcutLinks.forward(intent?.dataString)
      if (link != null) {
        startActivity(
          Intent(Intent.ACTION_VIEW, Uri.parse(link))
            .setClassName(this, "$packageName.MainActivity")
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP),
        )
      }
    } finally {
      finish()
    }
  }
}
