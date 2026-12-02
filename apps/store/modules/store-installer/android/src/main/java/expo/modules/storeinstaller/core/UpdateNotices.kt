package expo.modules.storeinstaller

/** Pure memory of which update versions the owner was already told about. No Android imports. */
object UpdateNotices {
  data class Outdated(val packageName: String, val name: String, val versionCode: Long)

  const val STORE_ID = "store"
  const val STORE_PACKAGE = "com.haroon.store"

  /**
   * The package to check for a release id: the Store itself or the sibling table compiled into the Store, never the
   * manifest's own packageName (Install ignores that too). Null for an id this Store cannot install, so it is not announced.
   */
  fun packageFor(id: String, siblings: Map<String, String>): String? = if (id == STORE_ID) STORE_PACKAGE else siblings[id]

  data class Decision(val toNotify: List<Outdated>, val remembered: Map<String, Long>)

  /**
   * Tell the owner once per new version. An app is announced only when its available versionCode is higher than the
   * last one announced for it. A rollback lowers the memory to the version now offered, so a newer release after it
   * announces again. The returned memory holds only apps that are still outdated, so one that was updated
   * is forgotten and a later release announces again.
   */
  fun decide(outdated: List<Outdated>, notified: Map<String, Long>): Decision {
    val fresh = outdated.filter { (notified[it.packageName] ?: 0L) < it.versionCode }
    val remembered = outdated.associate { it.packageName to it.versionCode }
    return Decision(fresh, remembered)
  }

  fun encode(m: Map<String, Long>): String = m.entries.sortedBy { it.key }.joinToString(",") { "${it.key}=${it.value}" }

  fun decode(s: String?): Map<String, Long> =
    s.orEmpty().split(',').mapNotNull { part ->
      val i = part.lastIndexOf('=')
      if (i <= 0) null else part.substring(i + 1).toLongOrNull()?.let { part.substring(0, i) to it }
    }.toMap()
}
