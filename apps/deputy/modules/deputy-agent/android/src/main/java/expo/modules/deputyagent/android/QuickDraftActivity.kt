package expo.modules.deputyagent.android

import android.app.Activity
import android.content.Intent
import android.os.Bundle
import expo.modules.deputyagent.core.QuickDraft
import expo.modules.deputyagent.core.QuickDraftInbox
import expo.modules.deputyagent.core.QuickOpen

/**
 * Not exported: only Deputy's own tile, its home-screen widget and the shortcuts Deputy pinned (which the launcher starts as Deputy) reach it.
 * It hands the request to Deputy's screen, a draft or a part of the screen to show, and opens it; it never starts a run.
 */
class QuickDraftActivity : Activity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    try {
      // Only the id is read, and the task is looked up in Deputy's own store; a bad parcel must not crash Deputy.
      val request = runCatching {
        QuickOpen.parse(intent.action, intent.getStringExtra(QuickOpen.EXTRA_TASK_ID)) { id -> OwnerStore.tasks(this).firstOrNull { it.id == id } }
      }.getOrNull()
      if (request is QuickDraft.Deleted) TaskShortcuts.disable(this, request.taskId)
      request?.let(QuickDraftInbox::put)
      packageManager.getLaunchIntentForPackage(packageName)?.let { startActivity(it.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
    } finally {
      finish()
    }
  }
}
