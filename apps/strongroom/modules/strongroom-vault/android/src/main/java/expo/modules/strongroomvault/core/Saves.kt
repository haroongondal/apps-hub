package expo.modules.strongroomvault.core

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.put

sealed interface SaveAction {
  data class Create(val name: String) : SaveAction

  data class Update(val id: String) : SaveAction
}

/**
 * [current]: the password typed in a change form's current-password box, which names the login when the form shows no username.
 * [unfinished]: a suggestion the person took, kept before the site has it ([SignUps]).
 */
data class PendingSave(
  val requester: Requester,
  val label: String,
  val username: String,
  val password: String,
  val at: Long,
  val current: String? = null,
  val unfinished: Boolean = false,
) {
  override fun toString() = "PendingSave(requester=$requester, label=$label, username=$username, password=***, at=$at, current=${current?.let { "***" }}, unfinished=$unfinished)"
}

/** What a submitted form saves; [current] as in [PendingSave]. */
class Submitted(val username: String, val password: String, val current: String?) {
  override fun toString() = "Submitted(username=$username, password=***)"

  companion object {
    /** The box whose value is saved: the new password where the form takes one. */
    fun box(form: DetectedForm): Int? = form.newPassword ?: form.password

    /** The other boxes a save reads: Android asks to save when one of these changed, too. */
    fun beside(form: DetectedForm): List<Int> = listOfNotNull(form.username, form.current, form.password).filter { it != box(form) }

    fun of(form: DetectedForm, values: List<String?>): Submitted? {
      fun typed(i: Int?) = i?.let { values[it] }?.takeIf { it.isNotEmpty() }
      val new = typed(form.newPassword)
      val current = typed(form.current ?: form.password)
      return Submitted(typed(form.username).orEmpty(), new ?: current ?: return null, current.takeIf { new != null && form.password != form.newPassword })
    }
  }
}

object Saves {
  fun decide(index: List<IndexItem>, r: Requester, username: String, label: String): SaveAction =
    // "Bob" and "bob" can be two accounts: the exact one first, a near match only when it is the only one, else a new login.
    MatchIndex.find(index, r).let { found -> found.getOrNull(Usernames.pick(found.map { it.username }, username)) }
      ?.let { SaveAction.Update(it.id) } ?: SaveAction.Create(label)

  fun link(login: Entry.Login, r: Requester): Entry.Login =
    if (Matching.matches(login, r)) {
      login
    } else when (r) {
      // The prompt refuses these too; a caller that skipped it still can't add http beside https or give a package a second certificate.
      is Requester.Web -> if (login.holdsHttpsSiteFor(r.site)) login else login.copy(sites = login.sites + r.site)
      is Requester.App -> if (login.holdsPackageWithOtherCert(r.id)) login else login.copy(apps = login.apps + AppLink(r.id, r.reportedDomain))
    }

  /** Null when the sealer throws; the caller then fails the save request instead of pretending it was kept. */
  fun seal(sealer: Sealer, p: PendingSave): ByteArray? {
    val plain = buildJsonObject {
      put("requester", p.requester.toJson())
      put("label", p.label)
      put("username", p.username)
      put("password", p.password)
      put("at", p.at)
      if (p.current != null) put("current", p.current)
      if (p.unfinished) put("unfinished", true)
    }.toString().toByteArray(Charsets.UTF_8)
    return try {
      sealer.seal(plain)
    } catch (e: Exception) {
      null
    } finally {
      plain.fill(0)
    }
  }

  fun openAll(sealer: Sealer, sealed: List<ByteArray>): Pair<List<PendingSave>, Int> {
    val opened = sealed.mapNotNull { open(sealer, it) }
    return opened to sealed.size - opened.size
  }

  /** [fixing]: logins on today's list, whose old password is kept beside the saved one until the person says the site took it. */
  fun apply(vault: Vault, pending: List<PendingSave>, fixing: Set<String> = emptySet()): Int {
    var written = 0
    for (held in pending.sortedBy { it.at }) {
      // The last check, whatever the form looked like: a password never passes for a username, which lists show.
      val p = if (listOfNotNull(held.password, held.current).any { it.trim() == held.username.trim() }) held.copy(username = "") else held
      val stored = vault.contents()
      val index = stored.index()
      val found = decide(index, p.requester, p.username, p.label)
      // With no username this may be another account of the site, and an update would wipe the only password of the one saved here.
      val unnamed = Usernames.key(p.username).isEmpty()
      val here = MatchIndex.find(index, p.requester)
      val changed = if (p.current == null || !unnamed) null else here.filter { stored.holds(it.id, p.current) }.singleOrNull()
      if (changed == null && unnamed && here.any { stored.holds(it.id, p.password) }) continue
      // Saved here without a username, by a suggestion taken or a page that shows none. The same site and password make it this login.
      val nameless = here.filter { Usernames.key(it.username).isEmpty() }.map { it.id to stored.offered[it.id] as Entry.Login }.filter { (_, login) -> login.password == p.password }
      val action = when {
        changed != null -> SaveAction.Update(changed.id)
        p.unfinished || unnamed && found is SaveAction.Update && !(found.id in fixing && found.id !in stored.waiting) -> SaveAction.Create(p.label)
        else -> found
      }
      when (action) {
        is SaveAction.Create -> {
          val named = nameless.firstOrNull()?.let { (id, login) -> id to SignUps.settled(login.copy(username = p.username)) }
          val login = named?.second ?: link(Entry.Login(action.name, p.username, p.password, emptyList(), emptyList(), if (p.unfinished) SignUps.NOTE else "", 0), p.requester)
          vault.put(named?.first, login)
          written++
        }
        is SaveAction.Update -> {
          val login = stored.offered[action.id] as? Entry.Login ?: continue
          // The old password typed once more while the new one waits for the site is no update.
          if (!stored.holds(action.id, p.password)) {
            if (action.id !in stored.waiting && action.id in fixing) vault.replacePassword(action.id, p.password) else vault.put(action.id, login.copy(password = p.password))
            written++
          } else if (login.password != p.password) {
            continue
          }
          // This login has the password now, so one kept at the tap for the same site has nothing left to keep.
          for ((id, kept) in nameless) if (id != action.id && SignUps.untouched(kept)) vault.delete(id)
        }
      }
    }
    return written
  }

  /** The login has this password, or had it before the new one that still waits for its site. */
  private fun Contents.holds(id: String, password: String) = (offered[id] as? Entry.Login)?.password == password || waiting[id]?.old == password

  // Catches StackOverflowError too: kotlinx recurses on nesting, and an Error would slip past callers' catch (e: Exception).
  private fun open(sealer: Sealer, blob: ByteArray): PendingSave? {
    val plain = try {
      sealer.open(blob)
    } catch (e: Exception) {
      null
    } ?: return null
    return try {
      val o = Json.parseToJsonElement(String(plain, Charsets.UTF_8)).jsonObject
      PendingSave(o.obj("requester").requester(), o.string("label"), o.string("username"), o.string("password"), o.long("at"), o.absentOrNull("current"), "unfinished" in o)
    } catch (e: IllegalArgumentException) {
      null
    } catch (e: StackOverflowError) {
      null
    } finally {
      plain.fill(0)
    }
  }
}
