package expo.modules.strongroomvault.core

/**
 * Which password boxes of one form take a new password, so a suggestion is offered there and fills them all. The extension's
 * newPasswordBoxes (signup-rules.ts), rule for rule; both read signup-cases.json.
 */
object SignupBoxes {
  enum class Kind { CURRENT, OTHER, REPEAT, NEW, PLAIN }

  // "newpassword" and "passwordConfirm" are one word to a page; every spelling of password is set apart first, so the words beside it stand alone.
  private val PASSWORD = Regex("passwords?|passwd|pass|pwd|psw")
  private val SAYS_PASSWORD = Regex("(?<!com|by)pass(word|wd)?s?(?![a-z])|pwd|psw")
  private val WORDS = listOf(
    Kind.CURRENT to word("current|old|existing|previous"),
    Kind.OTHER to word("pin|mpin|tpin|otp|code|security|secret|answer|memorable|cvc|cvv|card"),
    Kind.REPEAT to word("confirm|confirmation|repeat|re|retype|reenter|again|verify"),
    Kind.NEW to word("new|create|choose"),
  )

  private fun word(words: String) = Regex("(?<![a-z])($words)(?![a-z])")

  /** "Password", "login_pwd", but not "passenger" or "compass". */
  fun saysPassword(text: String): Boolean = SAYS_PASSWORD.containsMatchIn(text)

  /** What a box's name, id, placeholder and label say it is; [text] is in lower case with camelCase taken apart. */
  fun kindOf(text: String): Kind = PASSWORD.replace(text, " password ").let { t -> WORDS.firstOrNull { (_, words) -> words.containsMatchIn(t) }?.first } ?: Kind.PLAIN

  /** The places of the boxes to fill, the new password first and then its repeat; empty for a sign-in or when it can't be told. */
  fun find(kinds: List<Kind>): List<Int> {
    val open = kinds.indices.filter { kinds[it] != Kind.CURRENT && kinds[it] != Kind.OTHER }
    val first = kinds.indexOf(Kind.NEW)
    if (first >= 0) {
      val after = open.filter { it > first }
      // The page names only the new one: the box after it is its repeat.
      return listOf(first) + after.filter { kinds[it] != Kind.PLAIN }.ifEmpty { after.take(1) }
    }
    val repeat = kinds.indexOf(Kind.REPEAT)
    if (repeat >= 0) return open.lastOrNull { it < repeat }?.let { listOf(it, repeat) }.orEmpty()
    val current = kinds.lastIndexOf(Kind.CURRENT)
    if (current >= 0) return open.filter { it > current }.takeIf { it.size <= 2 }.orEmpty()
    // Two are a new password and its repeat; before those, a third is the current one. An extra box of another kind (a PIN) makes two of them a guess.
    return if (open.size == 2 && kinds.size == 2) open else if (open.size == 3) open.drop(1) else emptyList()
  }
}
