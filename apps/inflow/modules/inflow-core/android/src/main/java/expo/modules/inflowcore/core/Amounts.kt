package expo.modules.inflowcore.core

import java.math.BigDecimal

object Amounts {
  private const val MAX_DIGITS = 20
  // Commas are dropped wherever they sit, so lakh grouping ("1,50,000") reads as one number.
  private val NUMBER = Regex("\\d+(?:,\\d+)*(?:\\.\\d+)?")

  /**
   * Every number in the text (Urdu and Arabic digits too) as minor units. A number that is not a whole count of minor units, or does not fit a Long, is left out.
   * The Arabic decimal and thousands separators (U+066B, U+066C) read as '.' and ',', so "١٢٫٥٠" is 12.50, not 12 and 50.
   */
  fun inText(text: String): Set<Long> = NUMBER.findAll(ascii(text)).mapNotNull { minor(it.value) }.toSet()

  /** Every number in the text with all its decimals ("12.4350" as 12.435), once for each time it stands there. */
  fun numbers(text: String): List<BigDecimal> =
    NUMBER.findAll(ascii(text)).map { it.value.replace(",", "") }.filter { it.length <= MAX_DIGITS }.map { BigDecimal(it).stripTrailingZeros() }.toList()

  private fun ascii(text: String): String = Digits.ascii(text).replace('\u066B', '.').replace('\u066C', ',')

  private fun minor(n: String): Long? {
    val whole = n.substringBefore('.').replace(",", "").toLongOrNull() ?: return null
    // More than two meaningful decimals is not money; skipping beats guessing.
    val frac = n.substringAfter('.', "").trimEnd('0')
    if (frac.length > 2 || whole > Long.MAX_VALUE / 100 - 1) return null
    return whole * 100 + frac.padEnd(2, '0').toLong()
  }
}
