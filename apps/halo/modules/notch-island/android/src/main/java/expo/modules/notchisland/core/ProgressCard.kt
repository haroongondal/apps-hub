package expo.modules.notchisland.core

/**
 * One ongoing progress notification: its key, app, title and percent only, never its body text. A null percent is indeterminate.
 * lockedTitle is what the lock screen may show: the same title for a public notification, the public version's for a private
 * one, and null when it has none.
 */
data class ProgressSnapshot(val key: String, val pkg: String, val title: String, val percent: Int?, val updatedAt: Long, val lockedTitle: String? = title)

data class ProgressText(val title: String, val subtitle: String)

object Progress {
  private val SKIP_CATEGORIES = setOf("call", "alarm", "transport")
  private val PROGRESS_CATEGORIES = setOf("progress", "navigation")

  fun qualifies(ongoing: Boolean, category: String?, progressMax: Int, ownCard: Boolean): Boolean =
    ongoing && !ownCard && category !in SKIP_CATEGORIES && (progressMax > 0 || category in PROGRESS_CATEGORIES)

  fun percent(progress: Int, max: Int, indeterminate: Boolean): Int? =
    if (indeterminate || max <= 0) null else (progress.toLong() * 100 / max).toInt().coerceIn(0, 100)

  fun newest(all: Collection<ProgressSnapshot>): ProgressSnapshot? = all.maxByOrNull { it.updatedAt }

  /** The card for the lock state at bind time; locked or unknown (null) shows only lockedTitle, and no card without one. */
  fun forLock(p: ProgressSnapshot?, locked: Boolean?): ProgressSnapshot? = when {
    p == null -> null
    locked == false -> p
    else -> p.lockedTitle?.let { p.copy(title = it) }
  }

  // A call hides the card; media and timer rows stay above it, so it never displaces them.
  fun show(enabled: Boolean, progress: ProgressSnapshot?, rowsAbove: List<String>): Boolean =
    enabled && progress != null && "call" !in rowsAbove

  fun text(p: ProgressSnapshot, appLabel: String): ProgressText =
    ProgressText(
      p.title.replace(Regex("\\s+"), " ").trim(),
      listOfNotNull(appLabel.ifBlank { null }, p.percent?.let { "${it.coerceIn(0, 100)}%" }).joinToString("  ·  "),
    )
}
