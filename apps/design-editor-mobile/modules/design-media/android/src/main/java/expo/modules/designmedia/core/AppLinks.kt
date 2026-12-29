package expo.modules.designmedia.core

import expo.modules.designmedia.applink.AppLinkGuard
import expo.modules.designmedia.applink.SiblingPackages

object AppHealth {
  const val AUTHORITY = "com.haroon.designeditor.applink"
  const val PATH = "health"
  const val APP_ID = "design-editor"
  const val LIMIT = 1
  val COLUMNS = arrayOf("app_id", "accessibility", "listener", "ai_source", "last_seen_at")
  const val AI_SOURCE_FILE = "ai-source.txt"
  const val HEARTBEAT_FILE = "last-seen-at.txt"
  private val SOURCES = setOf("hub", "none") // the contract also allows "own"; this app has no key of its own

  fun aiSource(text: String?): String = text?.trim()?.takeIf { it in SOURCES } ?: "none"

  fun lastSeen(text: String?): Long? = text?.trim()?.toLongOrNull()?.takeIf { it > 0 }

  fun rows(aiSourceText: String?, heartbeatText: String?): List<Array<Any?>> =
    listOf(arrayOf(APP_ID, null, null, aiSource(aiSourceText), lastSeen(heartbeatText)))
}

// A hand-off to a sibling starts only when the sibling check passes; otherwise nothing is sent and the caller says "not installed".
object TrustedStart {
  fun begin(trusted: () -> Boolean, start: () -> Unit): Boolean {
    if (!trusted()) return false
    start()
    return true
  }
}

// Design with AI's two buttons start the Store or AI hub on their own screen. The Store is not in SiblingPackages (nothing is
// sent to it), so this checks the package and the owner's signature itself. Nothing but these two packages can be opened.
object OpenApp {
  const val STORE = "com.haroon.store"
  private val TARGETS = mapOf("store" to STORE, "aihub" to SiblingPackages.AI_HUB)

  fun packageFor(target: String): String? = TARGETS[target]

  fun outcome(pkg: String?, launchable: Boolean, signaturesMatch: Boolean): String = when {
    pkg == null -> "refused"
    !launchable -> "not_installed"
    !signaturesMatch -> "refused"
    else -> "opened"
  }
}

object DeputyProposal {
  const val ACTION = "com.haroon.deputy.action.PROPOSE_TASK"
  const val DEPUTY_PACKAGE = SiblingPackages.DEPUTY
  const val REQUEST_CODE = 0x5C20
  val SPEC = mapOf(
    "task" to AppLinkGuard.ExtraSpec(AppLinkGuard.ExtraType.STRING, max = 300, required = true),
    "context" to AppLinkGuard.ExtraSpec(AppLinkGuard.ExtraType.STRING, max = 2000),
    "apps" to AppLinkGuard.ExtraSpec(AppLinkGuard.ExtraType.STRING_ARRAY, max = 20),
    "ref" to AppLinkGuard.ExtraSpec(AppLinkGuard.ExtraType.LONG),
  )

  fun extras(task: String, apps: List<String>): Map<String, Any>? {
    val raw = if (apps.isEmpty()) mapOf("task" to task) else mapOf("task" to task, "apps" to apps)
    return (AppLinkGuard.validateExtras(SPEC, raw) as? AppLinkGuard.ExtrasCheck.Ok)?.extras
  }

  fun outcome(resultOk: Boolean, code: String?): String = when {
    resultOk && code == "handed_over" -> "handed_over"
    code == null || code == "cancelled" -> "cancelled"
    else -> "refused"
  }
}

// An always-on face made here, for Halo (app-link-contract README, "ADD_FACE and the face file"). Halo shows it and adds it only on the owner's tap.
object HaloFace {
  const val ACTION = "com.haroon.halo.action.ADD_FACE"
  const val HALO_PACKAGE = SiblingPackages.HALO
  const val REQUEST_CODE = 0x5C21
  const val MAX_CHARS = 12 * 1024 * 1024 // the contract's fileBytes; Halo reads no more

  fun outcome(resultOk: Boolean, code: String?): String = when {
    resultOk && code == "added" -> "added"
    code == "refused" -> "refused"
    else -> "cancelled"
  }

  // Why nothing was started: no Halo, a Halo from before faces, or an app with its name that is not the owner's.
  fun notStarted(installed: Boolean, signaturesMatch: Boolean): String = when {
    !installed -> "missing"
    signaturesMatch -> "old"
    else -> "refused"
  }
}

// Nexus's share screen (pdf-editor-mobile ShareRules.MAX_ITEMS) refuses a share of more than 10 files outright,
// and only this app's gallery photos may be granted to it, never a file from this app's own storage.
object NexusShare {
  const val PACKAGE = SiblingPackages.NEXUS
  const val MAX = 10

  fun ids(uris: List<String>, galleryBase: String): List<Long>? {
    if (uris.size !in 1..MAX) return null
    val ids = uris.map { galleryImageId(it, galleryBase) ?: return null }
    return ids.distinct().takeIf { it.size == ids.size }
  }
}

object PhotoTimes {
  const val LIMIT = 500

  fun takenAt(dateTakenMs: Long?, modifiedS: Long): Long = dateTakenMs?.takeIf { it > 0 } ?: (modifiedS * 1000)

  // Oldest first. Over the limit, an even spread across the window: taking the first 500 made a "last year" reel
  // out of January alone.
  fun within(rows: List<Pair<Long, Long>>, fromMs: Long, toMs: Long, only: Set<Long>?): List<Pair<Long, Long>> {
    val sorted = rows.filter { (id, at) -> at in fromMs until toMs && (only == null || id in only) }
      .sortedWith(compareBy({ it.second }, { it.first }))
    if (sorted.size <= LIMIT) return sorted
    return List(LIMIT) { sorted[(it.toLong() * sorted.size / LIMIT).toInt()] }
  }

  // The reel picker's photos (ReelCandidates.gallery): the same even spread, also when the search narrowed them to `only`.
  fun forReel(rows: List<Pair<Long, Long>>, fromMs: Long, toMs: Long, only: Set<Long>?): List<Long> =
    within(rows, if (only != null) Long.MIN_VALUE else fromMs, if (only != null) Long.MAX_VALUE else toMs, only).map { it.first }

  // Photos per local day in [fromMs, toMs), every photo counted (the suggested reels' chips): day is the local midnight in ms.
  fun dayCounts(times: List<Long>, fromMs: Long, toMs: Long, zone: java.time.ZoneId): List<Pair<Long, Int>> {
    val by = java.util.TreeMap<Long, Int>()
    for (t in times) {
      if (t < fromMs || t >= toMs) continue
      val day = java.time.Instant.ofEpochMilli(t).atZone(zone).toLocalDate().atStartOfDay(zone).toInstant().toEpochMilli()
      by[day] = (by[day] ?: 0) + 1
    }
    return by.map { it.key to it.value }
  }
}
