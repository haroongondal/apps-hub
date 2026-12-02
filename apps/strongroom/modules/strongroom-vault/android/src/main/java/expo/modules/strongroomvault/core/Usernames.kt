package expo.modules.strongroomvault.core

import java.util.Locale

/**
 * strongroom-core's sameUsername, rule for rule: a saved sign-in updates a login only when both ends agree it is the same
 * username, so a synced login never splits into two. Only these edge characters are removed (not every isWhitespace one),
 * and the lowercasing is Unicode's locale-free full mapping. Shared cases: test/resources/username-cases.json.
 */
object Usernames {
  private const val EDGE = " \t\r\n\u000C\u000B "

  fun key(username: String): String = username.trim { it in EDGE }.lowercase(Locale.ROOT)

  fun same(a: String, b: String): Boolean = key(a) == key(b)

  /** Which saved username a sign-in updates: the first exact match, else the only one [same] accepts; -1 for none or several. */
  fun pick(saved: List<String>, username: String): Int {
    val exact = saved.indexOf(username)
    if (exact >= 0) return exact
    val loose = saved.indices.filter { same(saved[it], username) }
    return if (loose.size == 1) loose[0] else -1
  }
}
