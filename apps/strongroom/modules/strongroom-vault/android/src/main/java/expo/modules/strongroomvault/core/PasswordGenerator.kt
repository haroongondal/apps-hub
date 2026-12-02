package expo.modules.strongroomvault.core

import java.security.SecureRandom

/** Passwords for signup forms. No look-alikes (l, I, O, 0, 1) and only symbols most sites accept. */
object PasswordGenerator {
  const val MIN_LENGTH = 8
  const val MAX_LENGTH = 64
  private const val SYMBOLS = "!@#%-_"
  private val LETTERS_AND_DIGITS = listOf("ABCDEFGHJKLMNPQRSTUVWXYZ", "abcdefghijkmnopqrstuvwxyz", "23456789")
  private val random = SecureRandom()

  /** The length of a suggestion for boxes that hold at most [maxLengths] characters (null: no limit), so no box cuts it; null when one holds fewer than 8. */
  fun lengthFor(maxLengths: List<Int?>, preferred: Int = 20): Int? {
    val cap = maxLengths.filterNotNull().minOrNull() ?: return preferred
    return if (cap < MIN_LENGTH) null else minOf(cap, preferred)
  }

  /** A password of [length] (kept between 8 and 64) with every class once; [symbols] false leaves the symbols out. */
  fun generate(length: Int = 20, symbols: Boolean = true): String {
    val classes = if (symbols) LETTERS_AND_DIGITS + SYMBOLS else LETTERS_AND_DIGITS
    val all = classes.joinToString("")
    val n = length.coerceIn(MIN_LENGTH, MAX_LENGTH)
    val chars = classes.map { it[random.nextInt(it.length)] } + List(n - classes.size) { all[random.nextInt(all.length)] }
    return chars.shuffled(random).joinToString("")
  }
}
