package expo.modules.strongroomvault.android

import android.app.Activity
import android.content.Intent
import android.os.Bundle
import android.view.autofill.AutofillManager
import android.widget.Toast
import expo.modules.strongroomvault.core.AuthRequest
import expo.modules.strongroomvault.core.SignUps
import kotlin.concurrent.thread

/**
 * Where a tap on "Use a strong password" lands. Not exported and with nothing to see: it makes the password, keeps it (sealed for the next unlock
 * while the vault is locked) and only then hands it to the form. One that couldn't be kept is never filled.
 */
class SuggestActivity : Activity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    val req = AuthRequest.parse { intent.getStringExtra(it) }?.takeIf { it.mode == "suggest" }
    val boxes = Datasets.boxes(intent)
    if (req == null || boxes.isEmpty()) return finish()
    // Off the main thread: the vault can be busy for seconds under an Argon2 unlock.
    thread(name = "strongroom-suggest") {
      val dataset = runCatching {
        val made = SignUps.take(req.requester, req.label, Datasets.length(intent), System.currentTimeMillis())
        if (VaultHolder.keep(this, made)) Datasets.suggested(boxes, made.password) else null
      }.getOrNull()
      runOnUiThread {
        if (dataset != null) setResult(RESULT_OK, Intent().putExtra(AutofillManager.EXTRA_AUTHENTICATION_RESULT, dataset))
        else Toast.makeText(this, NOT_KEPT, Toast.LENGTH_LONG).show()
        finish()
      }
    }
  }

  private companion object {
    const val NOT_KEPT = "Strongroom couldn't keep a new password, so it didn't fill one. Open Strongroom and try again."
  }
}
