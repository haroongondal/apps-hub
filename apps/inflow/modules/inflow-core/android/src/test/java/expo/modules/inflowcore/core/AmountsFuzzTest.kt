package expo.modules.inflowcore.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** Wave 16: Amounts and Digits on figures generated in every script and grouping, and on mutated texts. */
class AmountsFuzzTest {
  private val fixtures = listOf(
    "Your bill of Rs. 1,50,000 is due on 12 Nov", "PKR 593,249.01 Credited", "١٢٫٥٠ روپے", "۱۲۳۴۵", "Rs 0.5 and 7.25 and 1,500.000",
    "99999999999999999999", "92233720368547758.07", "1,,2,,3", "1.2.3.4", "PKR 1,700.00/-", "Total: ٢٬٥٠٠٫٧٥",
  )

  @Test fun everyGeneratedFigureIsFound() {
    val r = FuzzRng(16_201L)
    val cases = List(4000) {
      val minor = when (r.int(4)) {
        0 -> r.long(1_000_000)
        1 -> r.long(100_000_000_000L)
        2 -> r.long(Long.MAX_VALUE / 100 - 1) / 100 * 100
        else -> r.long(100)
      }
      var figure = Fuzz.money(r, minor)
      if ('.' in figure && r.chance(20)) figure += "0".repeat(r.range(1, 3))   // trailing zeros are not meaningful decimals
      val zero = r.pick(Fuzz.DIGIT_ZEROS)
      figure = Fuzz.digitsIn(zero, figure)
      if (zero == '٠' && r.chance(50)) figure = figure.replace(',', '٬').replace('.', '٫')
      val text = r.pick(listOf("Rs.%s", "PKR %s/-", "Your bill of Rs %s is due", "%s روپے", "Total: %s.", "\u200F%s\u200F", "Amount\n%s\n"))
        .format(figure)
      minor to text
    }
    Fuzz.each("amount grammar", cases, describe = { Fuzz.show(it.second) }) { (minor, text) ->
      val found = Amounts.inText(text)
      assertTrue("$minor not in $found", minor in found)
      assertTrue(found.all { it >= 0 })
    }
  }

  @Test fun mutatedTextsGiveOnlyRealAmounts() {
    Fuzz.each("amount mutant", Fuzz.mutants(16_202L, fixtures, 4000)) { text ->
      val ascii = Digits.ascii(text)
      assertEquals("one char for one", text.length, ascii.length)
      assertEquals("stable", ascii, Digits.ascii(ascii))
      assertTrue(ascii.none(Digits::foreign))
      for (i in text.indices) if (!Digits.foreign(text[i])) assertEquals(text[i], ascii[i])
      for (v in Amounts.inText(text)) assertTrue("$v", v in 0..Long.MAX_VALUE - 99)
    }
  }

  // The AI's amount is checked against Amounts (Ai.kt): every amount the bank parser reads must be one Amounts finds too.
  @Test fun theBankParsersAmountIsAlwaysOneAmountsFinds() {
    val r = FuzzRng(16_203L)
    val cases = List(2000) {
      val minor = r.long(10_000_000_000L)
      "PKR ${Fuzz.money(r, minor)} ${r.pick(listOf("Debited from your A/C: 0847-1***2310", "Credited to your A/C: *2310"))} on 2-Nov-26"
    }
    Fuzz.each("bank vs amounts", cases) { text ->
      val p = BankParser.parse(text)!!
      assertTrue(p.amountMinor in Amounts.inText(text))
    }
  }

  @Test fun longFiguresStayQuick() {
    val parts = listOf("1", "1,", "1.", ",", "۱", "٫", "٬", "1,1", "9".repeat(30))
    val r = FuzzRng(16_204L)
    val inputs = parts.map { it.repeat(50_000 / it.length) } + List(30) { List(20_000) { r.pick(parts) }.joinToString("") }
    Fuzz.each("amount long", inputs, limitMs = 2000) { text -> Amounts.inText(text).forEach { assertTrue(it >= 0) } }
  }
}
