package expo.modules.inflowcore.core

/** An account as other apps or files may see it: the bank's words and at most the last four digits, so a full card, account or IBAN number never comes out. */
object AccountLabel {
  const val MAX = 80

  fun of(account: String): String {
    val digits = account.filter(Char::isDigit)
    val words = account.split(Regex("[\\s\\p{Nd}*•#./:_-]+")).filter { w -> w.isNotEmpty() && !w.all { it == 'x' || it == 'X' } }
    val name = Briefing.clean(words.joinToString(" "), MAX - 9)
    val tail = if (digits.isEmpty()) "" else "****" + digits.takeLast(4)
    return listOf(name, tail).filter(String::isNotEmpty).joinToString(" ")
  }
}
