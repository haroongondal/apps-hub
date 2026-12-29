package expo.modules.inflowcore.core

import org.junit.Assert.assertEquals
import org.junit.Test

class AmountCheckTest {
  private val sent = """Current time: 2026-12-27T17:05 Sunday
{"text":"PKR 1,500.50 paid to Example Shop. Bill Rs 14380 by 6 Jan"} {"amount":"230.00","currency":"PKR"} {"text":"Subscription $9.99"}"""

  @Test fun onlyAmountsThatWereSentPass() {
    for ((answer, ok) in listOf(
      "You paid PKR 1,500.50 on 27 December." to true,
      "You paid PKR 1500.50." to true,
      "It is Rs. 14,380, due on 6 January 2027." to true,
      "Two payments, the last for 230 rupees." to true,
      "You got 3 messages at 10:30." to true,
      "\$9.99 was charged." to true,
      "روپے ۲۳۰" to true,
      "Nothing about that." to true,
      "You walked 7,412 steps a day and slept 6.7 hours." to true,
      "You spent PKR 1,730.50 in all." to false,
      "You spent 1730 this month." to false,
      "You spent PKR 500." to false,
      "You spent 500 rupees." to false,
      "That is 15% of it." to false,
      "You paid ₹230.00." to false,
      "You paid €230.00." to false,
      "About 14k in all." to false,
      "About fifteen thousand rupees." to false,
      "آپ نے ۱۷۳۰ روپے خرچ کیے" to false,
    )) assertEquals(answer, ok, AmountCheck.passes(answer, sent))
  }

  // A money question the plan gave no total for: every number must be the data's own, except a day, a time or a year.
  @Test fun inAMoneyQuestionBareNumbersAndCountsAreCheckedToo() {
    val facts = """{"text":"PKR 1,500.50 paid to Example Shop on 14 November. Bill Rs 14380 by 6 Jan"} PKR 230.00 Corner Cafe"""
    for ((answer, ok) in listOf(
      "You paid 230 at Corner Cafe on 12 November at 14:05." to true,
      "The bill is Rs 14,380, due 6 January 2027." to true,
      "It was on the 3rd at 5 pm, or 2026-11-12." to true,
      "Nothing in your payments answers that." to true,
      "You spent 850 on snacks." to false,
      "You paid 14 times." to false,
      "You made 230 payments." to false,
      "You paid them twice." to false,
      "You paid fourteen times." to false,
      "The average is 700." to false,
      "You gave Ali 5." to false,
    )) assertEquals(answer, ok, AmountCheck.passes(answer, facts, money = true))
  }

  // The stars, bars and quotes of a formatted answer are not on the screen, so they must not hide a count or part a sign from its number.
  @Test fun aFormattedAnswerIsCheckedAsItReads() {
    val facts = "PKR 3.00 fee at Example Shop, PKR 230.00 Corner Cafe, USD 20.00 Streaming Example"
    for (three in listOf("**3** payments", "__3__ payments", "*3* payments", "`3` payments", "3 **payments**", "| 3 | payments |", "\\3 payments", "~~3~~ payments", "**3 payments**"))
      assertEquals(three, false, AmountCheck.passes("You made $three.", facts, money = true))
    for ((answer, ok) in listOf(
      "USD **230**" to false, "**USD** 230" to false, "| USD | 230 |" to false, "`\$`230" to false,
      "PKR **230**" to true, "| Shop | Amount |\n|---|---:|\n| Corner Cafe | PKR 230.00 |" to true, "- **Corner Cafe**: PKR 230.00\n- Streaming Example: **USD 20**" to true,
      "**1.** Corner Cafe, PKR 230\n**2.** Streaming Example, USD 20" to true,
    )) assertEquals(answer, ok, AmountCheck.passes(answer, facts, money = true))
  }

  @Test fun aCurrencyMustBeTheDatasOwnWrittenAsASignAWordOrACode() {
    val facts = "PKR 230.00 Corner Cafe USD 20.00 Streaming Example. Bill 14380"
    for ((answer, ok) in listOf(
      "PKR 230" to true, "Rs. 230" to true, "230 rupees" to true, "USD 20" to true, "\$20" to true, "20 dollars" to true, "PKR 14,380" to true,
      "US$ 20" to true, "20 US$" to true, "US$ 230" to false, "A$ 20" to false,
      "USD 230" to false, "INR 230" to false, "₹230" to false, "\$230" to false, "230 dollars" to false, "PKR 20" to false, "EUR 230" to false, "AED 14,380" to false,
    )) assertEquals(answer, ok, AmountCheck.passes(answer, facts))
  }

  @Test fun aCurrencyBelongsToTheNumberAfterItAndListsAndCountsOfMessagesAreNoAmounts() {
    val facts = "PKR 500.00 Careem Example Bank 1111\nUSD 20.00 Streaming Example Bank 2222\nPKR 75.00 Corner Cafe Bank 1111"
    for ((answer, ok) in listOf(
      "On 27 December 2026, PKR 500.00 went to Careem Example." to true,
      "In December 2026 USD 20.00 went to Streaming Example." to true,
      "1. PKR 500.00 to Careem Example\n2. USD 20.00 to Streaming Example" to true,
      "Two shops: 1) Careem Example, 2) Corner Cafe" to true,
      "I found 2 messages about it." to true,
      "It is due in 2 weeks." to true,
      "On 27 December 2026, PKR 700.00 went to Careem Example." to false,
      "PKR 20.00 went to Streaming Example." to false,   // the account before it ends in digits
      "USD 75.00 went to Corner Cafe." to false,
    )) {
      assertEquals("money: $answer", ok, AmountCheck.passes(answer, facts, money = true))
      if (ok) assertEquals(answer, true, AmountCheck.passes(answer, facts))
    }
  }
}
