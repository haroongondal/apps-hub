package expo.modules.deputyagent.core

/**
 * What the Quick Settings tile or a pinned saved-task shortcut asks Deputy's screen to show. It is only ever a draft:
 * nothing here starts a run, and Start on the screen goes through the same AgentRuntime.start and gate as the Run button.
 */
sealed class QuickDraft {
  /** The tile: an empty task box. */
  object New : QuickDraft()

  /** A pinned shortcut whose saved task is still there: its text and apps, read from Deputy's own store. */
  data class Task(val task: SavedTask) : QuickDraft()

  /** A pinned shortcut whose saved task was deleted; `taskId` names the shortcut to switch off. */
  data class Deleted(val taskId: String) : QuickDraft()

  /** The widget: a part of Deputy's screen, no draft. `key` is what App.tsx scrolls or switches to. */
  enum class Place(val key: String) { SAVED("saved"), HISTORY("history"), REPEATING("repeat") }

  data class Show(val place: Place) : QuickDraft()
}

/** The tile's and the shortcuts' intents. Both point at Deputy's own not-exported activity; the shortcut carries only a saved task id. */
object QuickOpen {
  const val ACTION_NEW_DRAFT = "expo.modules.deputyagent.action.NEW_DRAFT"
  const val ACTION_OPEN_TASK = "expo.modules.deputyagent.action.OPEN_SAVED_TASK"
  const val ACTION_OPEN_SAVED = "expo.modules.deputyagent.action.OPEN_SAVED"
  const val ACTION_OPEN_HISTORY = "expo.modules.deputyagent.action.OPEN_HISTORY"
  const val ACTION_OPEN_REPEATING = "expo.modules.deputyagent.action.OPEN_REPEATING"
  const val EXTRA_TASK_ID = "taskId"
  const val SHORTCUT_PREFIX = "task-"
  const val SHORT_LABEL_MAX = 25

  /** On a switched-off shortcut (the launcher shows it) and on Deputy's screen. */
  const val DELETED = "This task was deleted"
  const val PIN_UNSUPPORTED = "Your home screen can't add shortcuts. Run the task from Saved tasks instead."
  const val PIN_NO_TASK = "This task isn't saved any more."

  // Saved task ids are 8 characters of a UUID; anything looser than this is not one of Deputy's ids.
  private val ID = Regex("^[A-Za-z0-9_-]{1,64}$")

  fun isTaskId(s: String?): Boolean = s != null && ID.matches(s)

  fun shortcutId(taskId: String): String = SHORTCUT_PREFIX + taskId

  /** The saved task id a pinned shortcut stands for, or null for a shortcut that isn't one of Deputy's saved tasks. */
  fun taskIdOf(shortcutId: String): String? = shortcutId.takeIf { it.startsWith(SHORTCUT_PREFIX) }?.removePrefix(SHORTCUT_PREFIX)?.takeIf(::isTaskId)

  fun shortLabel(name: String): String {
    val n = name.trim()
    if (n.length <= SHORT_LABEL_MAX) return n
    val end = if (n[SHORT_LABEL_MAX - 2].isHighSurrogate()) SHORT_LABEL_MAX - 2 else SHORT_LABEL_MAX - 1
    return n.take(end).trimEnd() + "…"
  }

  /**
   * Reads one of Deputy's own requests. `taskIdExtra` is the only extra read; it must be a well-formed id, and the task is looked up
   * locally, so the shortcut never carries task text. Anything else is null: Deputy then opens as usual with no draft.
   */
  fun parse(action: String?, taskIdExtra: Any?, lookup: (String) -> SavedTask?): QuickDraft? = when (action) {
    ACTION_NEW_DRAFT -> QuickDraft.New
    ACTION_OPEN_SAVED -> QuickDraft.Show(QuickDraft.Place.SAVED)
    ACTION_OPEN_HISTORY -> QuickDraft.Show(QuickDraft.Place.HISTORY)
    ACTION_OPEN_REPEATING -> QuickDraft.Show(QuickDraft.Place.REPEATING)
    ACTION_OPEN_TASK -> (taskIdExtra as? String)?.takeIf(::isTaskId)?.let { id -> lookup(id)?.let { QuickDraft.Task(it) } ?: QuickDraft.Deleted(id) }
    else -> null
  }

  data class Pinned(val shortcutId: String, val enabled: Boolean)

  /** `disable`: shortcut ids whose task is gone. `update`: tasks whose pinned shortcut should carry their current name. */
  data class SyncPlan(val disable: List<String>, val update: List<SavedTask>)

  /** Brings pinned shortcuts in step with the saved tasks: a deleted task's shortcut is switched off, a renamed one relabelled. */
  fun sync(pinned: List<Pinned>, tasks: List<SavedTask>): SyncPlan {
    val byId = tasks.associateBy { it.id }
    val disable = mutableListOf<String>()
    val update = mutableListOf<SavedTask>()
    for (p in pinned) {
      if (!p.enabled) continue
      val id = taskIdOf(p.shortcutId) ?: continue
      val task = byId[id]
      if (task == null) disable += p.shortcutId else update += task
    }
    return SyncPlan(disable, update)
  }
}

/** Holds the one request the tile or a shortcut made until the screen takes it, like SharedInbox. */
object QuickDraftInbox {
  @Volatile private var pending: QuickDraft? = null
  @Volatile var listener: (() -> Unit)? = null

  fun put(d: QuickDraft) {
    pending = d
    listener?.invoke()
  }

  @Synchronized
  fun take(): QuickDraft? = pending.also { pending = null }
}
