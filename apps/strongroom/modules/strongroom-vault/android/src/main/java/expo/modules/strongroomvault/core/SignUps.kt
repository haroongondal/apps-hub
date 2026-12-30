package expo.modules.strongroomvault.core

/**
 * A suggested password is kept in the vault the moment it is taken, before it is filled: on a page that holds only what we filled, Android
 * offers no save, and the site would have the only copy. Until a save or the person adds the username, the login says it isn't finished.
 * The mark is the start of the note, as the import's is, so every device shows it and an older version keeps it.
 */
object SignUps {
  const val LABEL = "Not finished yet"
  const val NOTE = "$LABEL. Strongroom made this password for a new account. If you have the account now, add your username here. If you don't, delete this login."

  fun take(r: Requester, label: String, length: Int, at: Long) = PendingSave(r, label, "", PasswordGenerator.generate(length), at, unfinished = true)

  fun unfinished(login: Entry.Login): Boolean = login.note.startsWith(NOTE) && Usernames.key(login.username).isEmpty()

  /** Nothing in it but what [take] put there: the only one a save may delete. */
  fun untouched(login: Entry.Login): Boolean = unfinished(login) && login.note == NOTE && login.totp == null

  /** [login] as it is stored: with a username it is finished, so the mark goes and the person's own note stays. */
  fun settled(login: Entry.Login): Entry.Login =
    if (login.note.startsWith(NOTE) && !unfinished(login)) login.copy(note = login.note.removePrefix(NOTE).trimStart('\n')) else login
}
