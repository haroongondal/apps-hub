package expo.modules.strongroomvault.core

import java.time.LocalDate

/**
 * The expiry share's lock. ExpiryShare (Android) writes, deletes and reads the sealed index only inside it, so a switch-off deletes under the
 * same lock a writer takes and a sync in flight cannot bring the index back. Here, without Android, so JVM tests drive the same code.
 */
object ExpiryShareLock {
  private val lock = Any()

  // The switch is checked again under the lock: a sync thread that passed the check outside can otherwise write after set(false) deleted the file.
  fun writeIfStillOn(stillOn: () -> Boolean, write: () -> Unit, discard: () -> Unit) = synchronized(lock) {
    if (stillOn()) try { write() } catch (e: Exception) { discard() }
  }

  fun <T> locked(block: () -> T): T = synchronized(lock) { block() }

  fun readIf(enabled: Boolean, load: () -> List<ExpiryItem>): List<ExpiryItem> = if (enabled) load() else emptyList()
}

/**
 * What ExpiryLinkProvider answers (apps/strongroom/src/expiry-share.ts and the app-link-contract `health` share): the expiry rows from the
 * index, and the health row whatever the expiry switch says. Selection, projection and sort from the caller are ignored.
 */
object ExpiryLink {
  const val AUTHORITY = "com.haroon.strongroom.applink"
  const val PATH = "expiry"
  val ROW_COLUMNS = arrayOf("kind", "label", "expires_on", "days_left")
  const val LIST_LIMIT = 200

  const val HEALTH_PATH = "health"
  const val APP_ID = "strongroom"
  val HEALTH_COLUMNS = arrayOf("app_id", "accessibility", "listener", "ai_source", "last_seen_at")

  // Strongroom fills through the autofill service, so accessibility and listener are null.
  fun healthRow(lastSeenAt: Long?): Array<Any?> = arrayOf(APP_ID, null, null, "none", lastSeenAt)

  class Answer(val columns: Array<String>, val rows: List<List<Any?>>)

  fun answer(segments: List<String>, lastSeen: () -> Long?, expiry: () -> List<ExpiryItem>, today: LocalDate): Answer = when (segments) {
    listOf(PATH) -> Answer(ROW_COLUMNS, expiry().take(LIST_LIMIT).map { ExpiryIndex.row(it, today).toList() })
    listOf(HEALTH_PATH) -> Answer(HEALTH_COLUMNS, listOf(healthRow(lastSeen()).toList()))
    else -> throw IllegalArgumentException("Unknown path")
  }
}
