package expo.modules.strongroomvault.core

import java.nio.ByteBuffer
import java.util.UUID
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.add
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray

/**
 * A login's old password while its site hasn't taken the new one: a login record of its own, not a field, so an edit by an older build,
 * the browser or a sync merge can't drop it. Its id is an HMAC of the login's id under the vault key: whoever holds the key finds the pair by
 * working the id out again, and to the server it is a random id like any other. strongroom-core's old-password.ts is the same, rule for rule.
 */
object OldPassword {
  private const val LABEL = "(old password)"
  private const val NOTE = "The password this login had before you made a new one. Keep it until the site takes the new one."

  /** The id of the record that keeps a login's old password, by the login's id. */
  fun ids(vaultKey: ByteArray): (String) -> String {
    val key = Crypto.hkdf(vaultKey, "strongroom/v1/old-password-id")
    val mac = Mac.getInstance("HmacSHA256").apply { init(SecretKeySpec(key, "HmacSHA256")) }
    key.fill(0)
    return { loginId ->
      val b = ByteBuffer.wrap(mac.doFinal(loginId.toByteArray(Charsets.UTF_8)))
      // The version and variant bits of a random UUID, which every other record has.
      UUID(b.long and 0xf000L.inv() or 0x4000L, b.long and (3L shl 62).inv() or (1L shl 63)).toString()
    }
  }

  fun of(login: Entry.Login) = aside(login, LABEL, login.password, NOTE)

  /** The name a kept old password is shown by, whatever an edit has called it. */
  fun label(name: String) = if (name.endsWith(LABEL)) name else "$name $LABEL".trim()

  /** The new password as this phone keeps it to itself until the site has taken it (Vault, NEW_PASSWORD). */
  fun newOne(login: Entry.Login, password: String) = aside(login, "(new password)", password, "")

  // No sites and no apps, so autofill never offers it by itself.
  private fun aside(login: Entry.Login, label: String, password: String, note: String) =
    Entry.Login("${login.name} $label".trim(), login.username, password, emptyList(), emptyList(), note, 0)
}

/** Which of a waiting login's passwords the login itself holds now. */
enum class Holds(val id: String) { NEW("new"), OLD("old"), OTHER("other") }

/**
 * What is kept for a login whose site hasn't taken its new password yet: the old password and its record's id (null once that record is
 * gone), and the new one as it was [made] on this phone (null when another phone made it). [accepted]: the site took that one already, and the
 * login has changed since.
 */
class Waiting(val oldId: String?, val old: String?, val made: String?, current: String, val accepted: Boolean) {
  val holds: Holds = when (current) {
    made -> Holds.NEW
    old -> Holds.OLD
    else -> if (made == null) Holds.NEW else Holds.OTHER // without the new one here, anything but the old one is taken for it
  }

  override fun toString() = "Waiting(oldId=$oldId, holds=$holds)"
}

/** Everything in the vault, and by login id the ones [waiting] for their site. */
class Contents(val entries: Map<String, Entry>, val waiting: Map<String, Waiting>) {
  private val kept = waiting.values.mapNotNull { it.oldId }.toSet()

  /** Without the kept old passwords: what is filled, updated by a save, and checked. */
  val offered: Map<String, Entry> = entries - kept

  fun isKept(id: String) = id in kept

  /** How many logins lost the new password this phone still has: an export writes what the logins hold, so it lacks these. */
  val lostNewPasswords: Int get() = waiting.values.count { it.made != null && it.holds != Holds.NEW }

  /** What autofill may match, locked or not, and what a save may update: never a kept old password. */
  fun index(): List<IndexItem> = MatchIndex.build(offered, waiting.filterValues { !it.accepted }.keys)
}

/** [guards]: its site guards money or other accounts. [shared]: how many logins have this password, itself included. */
data class Fix(val id: String, val guards: Boolean, val shared: Int, val flags: Set<HealthFlag>)

/** The logins chosen for one day, in order, and those put off until the next. */
data class FixDay(val day: String, val picked: List<String> = emptyList(), val skipped: Set<String> = emptySet()) {
  fun skip(id: String) = copy(picked = picked - id, skipped = skipped + id)

  fun encode(): String = buildJsonObject {
    put("day", day)
    putJsonArray("picked") { picked.forEach { add(it) } }
    putJsonArray("skipped") { skipped.forEach { add(it) } }
  }.toString()

  companion object {
    fun decode(text: String): FixDay? = try {
      val o = Json.parseToJsonElement(text).jsonObject
      FixDay(o.string("day"), o.ids("picked"), o.ids("skipped").toSet())
    } catch (e: IllegalArgumentException) {
      null
    }

    private fun JsonObject.ids(key: String) = getOrElse(key) { throw IllegalArgumentException(key) }.jsonArray.map { it.jsonPrimitive.content }
  }
}

/** Ids, flag kinds and counts only, like HealthReport. [done] of today's picks need nothing more; [left] were not picked for today. */
data class FixPlan(val day: FixDay, val today: List<Fix>, val done: Int, val left: Int, val waiting: Map<String, Holds>)

object Fixes {
  const val PER_DAY = 5
  private const val SEALED_AS = "fixes"

  /** The day's choice as the phone stores it: sealed under the vault key, because it says which logins have weak passwords. */
  fun seal(vault: Vault, day: FixDay): ByteArray = vault.sealLocal(SEALED_AS, day.encode())

  fun open(vault: Vault, sealed: ByteArray?): FixDay? = sealed?.let { vault.openLocal(SEALED_AS, it) }?.let(FixDay::decode)

  /** [Saves.apply] with the last list this phone chose, so a save on a login being fixed keeps its old password. */
  fun applySaves(vault: Vault, saves: List<PendingSave>, sealed: ByteArray?): Int =
    Saves.apply(vault, saves, open(vault, sealed)?.picked.orEmpty().toSet())

  // Words in a site, app or entry name that mean money or email, and the big accounts people sign in to other sites with.
  // They only change the order, so a wrong guess costs nothing.
  private val WORDS = listOf("bank", "pay", "wallet", "money", "mail")
  private val ACCOUNTS = setOf(
    "google", "apple", "icloud", "microsoft", "microsoftonline", "live", "outlook", "office", "yahoo", "proton", "zoho", "gmx", "aol",
    "facebook", "github", "amazon", "wise", "stripe", "revolut", "coinbase", "binance", "kraken", "chase", "hsbc", "barclays",
  )
  private val SEPARATORS = Regex("[^\\p{L}\\p{N}]+")

  /**
   * The five for [date]: sites that guard money or other accounts first, then the password shared by the most logins, then the one with
   * the most wrong with it. The choice in [saved] stays for its whole day, because each fix changes the ranking of the rest.
   */
  fun plan(vault: Contents, report: HealthReport, saved: FixDay?, date: String): FixPlan {
    val fixes = ranked(vault.offered, report).associateBy { it.id }
    val waiting = vault.waiting.keys
    val start = saved?.takeIf { it.day == date } ?: FixDay(date)
    val more = fixes.keys.filter { it !in start.picked && it !in start.skipped && it !in waiting }.take(PER_DAY - start.picked.size)
    val day = start.copy(picked = start.picked + more)
    return FixPlan(
      day = day,
      today = day.picked.filter { it !in waiting }.mapNotNull { fixes[it] },
      done = day.picked.count { it !in fixes && it !in waiting },
      left = fixes.keys.count { it !in day.picked },
      waiting = vault.waiting.mapValues { it.value.holds },
    )
  }

  /** Whether no login can be chosen, today or on another day: the daily reminder stops then. */
  fun nothingLeft(vault: Contents, report: HealthReport): Boolean = report.items.all { it.id in vault.waiting }

  private fun ranked(entries: Map<String, Entry>, report: HealthReport): List<Fix> {
    val sizes = report.items.groupingBy { it.reuseGroup }.eachCount()
    return report.items.map { Fix(it.id, guards(entries[it.id] as Entry.Login), if (it.reuseGroup > 0) sizes.getValue(it.reuseGroup) else 1, it.flags) }
      .sortedWith(compareByDescending<Fix> { it.guards }.thenByDescending { it.shared }.thenByDescending { it.flags.size }.thenBy { it.id })
  }

  fun guards(login: Entry.Login): Boolean =
    (login.sites.map { it.host } + login.apps.flatMap { listOf(it.app.pkg, it.domain.orEmpty()) } + login.name)
      .flatMap { it.lowercase().split(SEPARATORS) }
      .any { part -> part in ACCOUNTS || WORDS.any { it in part } }

  /** The address "Open site" opens: a saved host and nothing else, https unless it was saved as http for an address at home (no public name). */
  fun siteUrl(login: Entry.Login): String? =
    login.sites.sortedByDescending { it.https }.firstNotNullOfOrNull { site ->
      Matching.normalizeHost(site.host)?.let { (if (site.https || !Matching.needsHostLabel(site)) "https://" else "http://") + it }
    }
}
