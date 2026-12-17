package expo.modules.deputyagent.android

import android.content.Context
import android.content.Intent
import android.content.pm.ShortcutInfo
import android.content.pm.ShortcutManager
import android.graphics.drawable.Icon
import expo.modules.deputyagent.core.QuickOpen
import expo.modules.deputyagent.core.SavedTask

/**
 * "Pin to home screen" for a saved task. The shortcut's intent is explicit, points at Deputy's own not-exported QuickDraftActivity
 * and carries only the saved task id; the text is looked up when it opens, and it opens a draft, never a run.
 */
object TaskShortcuts {
  private fun manager(c: Context): ShortcutManager? = c.getSystemService(ShortcutManager::class.java)

  private fun info(c: Context, t: SavedTask): ShortcutInfo {
    val intent = Intent(QuickOpen.ACTION_OPEN_TASK)
      .setClassName(c.packageName, QuickDraftActivity::class.java.name)
      .putExtra(QuickOpen.EXTRA_TASK_ID, t.id)
    return ShortcutInfo.Builder(c, QuickOpen.shortcutId(t.id))
      .setShortLabel(QuickOpen.shortLabel(t.name))
      .setLongLabel(t.name)
      .setIcon(Icon.createWithResource(c, c.applicationInfo.icon))
      .setIntent(intent)
      .build()
  }

  /** Copy for the screen, or null once the launcher was asked; the launcher then shows its own Add dialog. */
  fun pin(c: Context, taskId: String): String? {
    val sm = manager(c) ?: return QuickOpen.PIN_UNSUPPORTED
    if (!sm.isRequestPinShortcutSupported) return QuickOpen.PIN_UNSUPPORTED
    val task = OwnerStore.tasks(c).firstOrNull { it.id == taskId } ?: return QuickOpen.PIN_NO_TASK
    return if (runCatching { sm.requestPinShortcut(info(c, task), null) }.getOrDefault(false)) null else QuickOpen.PIN_UNSUPPORTED
  }

  /** A deleted task's shortcut stays on the home screen but is switched off; the launcher shows "This task was deleted". */
  fun disable(c: Context, taskId: String) {
    runCatching { manager(c)?.disableShortcuts(listOf(QuickOpen.shortcutId(taskId)), QuickOpen.DELETED) }
  }

  /** Run while Deputy is in front: switches off shortcuts whose task is gone and relabels the rest. A failure changes nothing. */
  fun sync(c: Context) {
    runCatching {
      val sm = manager(c) ?: return
      val plan = QuickOpen.sync(sm.pinnedShortcuts.map { QuickOpen.Pinned(it.id, it.isEnabled) }, OwnerStore.tasks(c))
      if (plan.disable.isNotEmpty()) sm.disableShortcuts(plan.disable, QuickOpen.DELETED)
      if (plan.update.isNotEmpty()) sm.updateShortcuts(plan.update.map { info(c, it) })
    }
  }
}
