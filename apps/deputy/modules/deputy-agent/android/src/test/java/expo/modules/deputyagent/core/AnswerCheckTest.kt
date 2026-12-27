package expo.modules.deputyagent.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class AnswerCheckTest {
  private val policy = Policy({ TrustLevel.STANDARD }, null, "com.haroon.deputy")
  private fun seen(vararg labels: String, pkg: String = "com.shop") = ObservationBuilder(policy, "Deputy").build(pkg) { page(pkg, "Shop", *labels) }!!
  private fun done(summary: String, missing: String? = null) = Call.Finish(true, summary, missing)

  @Test fun pricesAreReadInTheFormsShopsWriteThem() {
    for ((text, want) in listOf(
      "Rs 1,450" to 1450.0, "Rs. 1,450" to 1450.0, "Rs1,450" to 1450.0, "PKR 990.50" to 990.5, "$9.99" to 9.99, "₨ 850" to 850.0, "1,450 PKR" to 1450.0, "€12" to 12.0, "Pack of 5 Rs 990" to 990.0,
    )) assertEquals(text, listOf(want), AnswerCheck.prices(text))
    for (text in listOf("20W charger", "4.6 out of 5", "3 years", "5 hrs")) assertTrue(text, AnswerCheck.prices(text).isEmpty())
  }

  @Test fun anotherKindOfTaskIsNeitherHeldNorAddedTo() {
    val c = AnswerCheck("what is the price of the Volt charger", RUN_CODE)
    c.saw(seen("Volt, Rs 1,450", "Zap, Rs 990"))
    assertNull(c.hold(done("Rs 1,450"), filledIn = false))
    assertEquals("Rs 1,450", c.told(done("Rs 1,450")))
  }

  @Test fun anAnswerThatNeededNoScreenIsNeverHeld() = assertNull(AnswerCheck("cheapest", RUN_CODE).hold(done("x", "the date"), filledIn = true))

  @Test fun eachReasonHoldsOnceAndTwoAtMost() {
    val c = AnswerCheck("the cheapest charger", RUN_CODE)
    c.saw(seen("Volt, Rs 1,450", "Zap, Rs 990"))
    val f = done("Volt, Rs 1,450", "the rating")
    assertTrue(c.hold(f, false)!!.contains("isn't sorted"))
    assertTrue(c.hold(f, false)!!.contains("Zap, Rs 990"))
    assertNull(c.hold(f, true))
    assertEquals("Volt, Rs 1,450. Looked at about 2 results. Deputy didn't sort the list by price, so a cheaper one may be further down. Not found: the rating.", c.told(f))
  }

  @Test fun onlyALowToHighSortCounts() {
    for ((label, ok) in listOf(
      "Price: low to high" to true, "Lowest price" to true, "Price" to true, "Cheapest first" to true, "https://shop.example/s?k=charger&s=price-asc-rank" to true,
      "Price: high to low" to false, "Highest price first" to false, "Volt, price Rs 1,450" to false, "Sort" to false, "https://shop.example/s?k=price" to false, "https://shop.example/s?sort=price_desc" to false,
    )) {
      val c = AnswerCheck("the cheapest charger", RUN_CODE)
      c.did("com.shop", label)
      c.saw(seen("Zap, Rs 990"))
      assertEquals(label, ok, c.told(done("Zap, Rs 990")).endsWith("Looked at 1 result, sorted by price."))
    }
  }

  @Test fun oneSortedShopDoesNotVouchForAnother() {
    val c = AnswerCheck("the cheapest charger", RUN_CODE)
    c.did("com.shop", "Price: low to high")
    c.saw(seen("Zap, Rs 990"))
    c.saw(seen("Volt, Rs 1,450", pkg = "com.other"))
    assertNotNull(c.hold(done("Zap, Rs 990"), false))
  }
}
