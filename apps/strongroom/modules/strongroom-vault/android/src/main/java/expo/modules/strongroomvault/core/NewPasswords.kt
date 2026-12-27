package expo.modules.strongroomvault.core

/** One suggestion for a new-password box: a freshly made password, or with [username] the one already saved in that login. */
class NewPassword(val password: String, val username: String?) {
  override fun toString() = "NewPassword(username=$username)"
}

/**
 * What a new-password box is offered. A login of this site whose new password still waits for it gets exactly that one: the site would take a
 * fresh one instead, which is saved nowhere, and "The site accepted it" would then delete the only password that is left.
 */
object NewPasswords {
  /** [vault] is null while it is locked; [index], which says only that a login is being fixed, then stands in for it and nothing is offered there. */
  fun offers(vault: Contents?, index: List<IndexItem>, r: Requester, maxLengths: List<Int?>): List<NewPassword> {
    if (vault == null) return if (MatchIndex.find(index, r).any { it.fixing }) emptyList() else fresh(maxLengths)
    val matches = Matching.matcher(r)
    val waiting = vault.waiting.filterValues { !it.accepted }.mapNotNull { (id, w) -> (vault.entries[id] as? Entry.Login)?.takeIf { matches(it.sites, it.apps) }?.let { it to w } }
    if (waiting.isEmpty()) return fresh(maxLengths)
    val cap = maxLengths.filterNotNull().minOrNull() ?: Int.MAX_VALUE
    return waiting.mapNotNull { (login, w) ->
      val password = if (w.holds == Holds.OLD) w.made else login.password
      password?.takeIf { it.length <= cap }?.let { NewPassword(it, login.username.ifEmpty { login.name }) } // a box that cuts it would set another one
    }
  }

  private fun fresh(maxLengths: List<Int?>) =
    listOfNotNull(PasswordGenerator.lengthFor(maxLengths)?.let { NewPassword(PasswordGenerator.generate(it), null) })
}
