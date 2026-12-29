package expo.modules.inflowcore.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** "Always this category", for a name or for words in the message, money out and in. Every name here is made up. */
class CategoryRulesTest {
  private val day = 86_400_000L
  private val now = 1_800_000_000_000L
  private val store = MemoryLedgerStore()
  private val whatFor = WhatFor(store)
  private val ledger = Ledger(store, { null })
  private var item = 0L

  /** A payment with its own bank message. */
  private fun pay(name: String?, category: String?, at: Long = now - day, direction: Direction = Direction.OUT, text: String = "PKR 1,500 to $name", own: Boolean = false, label: String? = null): Long {
    val id = store.add(Parsed(direction, 150_000, "PKR", "Alfalah 4321", name, null), at, own)
    item++
    store.texts[item] = SearchText.normalize(text)
    store.addSource(id, item, Channel.SMS, null, at)
    if (category != null) store.setAiDetails(id, category, label)
    return id
  }

  private fun name(name: String, category: String, direction: Direction = Direction.OUT, since: Long = now) = CategoryRule(MoneyTotals.fold(name), category, since, direction)
  private fun words(text: String, category: String, direction: Direction = Direction.OUT, since: Long = now) = CategoryRule(WhatFor.phrase(text)!!, category, since, direction, words = true)
  private fun category(id: Long) = store.get(id)!!.category
  private fun arrives(name: String?, direction: Direction = Direction.OUT, text: String = "PKR 1,500 to $name", at: Long = now + day) = pay(name, null, at, direction, text).also { whatFor.sort(it) }

  @Test fun aShopsRuleSaysHowManyOlderPaymentsMoveAndMovesExactlyThose() {
    val byAi = pay("Example Shop", "Shopping", now - 9 * day)
    val waiting = pay("EXAMPLE SHOP", null, now - 8 * day)
    val byHand = pay("Example Shop", "Shopping", now - 7 * day).also { store.setCategory(it, "Health") }
    val there = pay("Example Shop", "Groceries", now - 6 * day)
    val moneyIn = pay("Example Shop", "Refund", now - 5 * day, Direction.IN)
    val own = pay("Example Shop", "Other", now - 4 * day, own = true)
    val other = pay("Example Shop Two", "Shopping", now - 3 * day)
    val rule = name("example shop", "Groceries")
    assertEquals(4 to 2, whatFor.reach(rule).let { it.found to it.moves })
    val still = listOf(byHand, there, moneyIn, own, other).associateWith { store.get(it) }
    assertNull(whatFor.save(rule, 2))
    assertEquals(listOf("Groceries", "Groceries"), listOf(byAi, waiting).map(::category))
    still.forEach { (id, was) -> assertEquals(was, store.get(id)) }
    assertEquals("Groceries", category(arrives("EXAMPLE SHOP")))
  }

  @Test fun onlyFromNowOnMovesNothingOlder() {
    pay("Example Shop", "Shopping", now - 9 * day)
    pay("Example Shop", null, now - 8 * day)
    val before = store.all()
    assertNull(whatFor.save(name("Example Shop", "Groceries"), null))
    whatFor.sortWaiting()
    assertEquals(before, store.all())
    assertEquals("Groceries", category(arrives("Example Shop")))
  }

  @Test fun aCountThatIsNoLongerTrueMovesNothingAndComesBack() {
    pay("Example Shop", "Shopping", now - 9 * day)
    val rule = name("Example Shop", "Groceries")
    val told = whatFor.reach(rule).moves
    pay("Example Shop", "Shopping", now - 8 * day)
    val before = store.all()
    assertEquals(2, whatFor.save(rule, told))
    assertEquals(before, store.all())
    assertEquals(emptyList<CategoryRule>(), store.rules())
  }

  @Test fun moneyInHasItsOwnRuleForTheSameName() {
    val salary = pay("Example Person", "Other income", now - 9 * day, Direction.IN)
    val lunch = pay("Example Person", Categories.TO_PEOPLE, now - 8 * day)
    assertNull(whatFor.save(name("Example Person", "Salary", Direction.IN), 1))
    assertEquals(listOf("Salary", Categories.TO_PEOPLE), listOf(salary, lunch).map(::category))
    assertEquals("Salary", category(arrives("EXAMPLE PERSON", Direction.IN)))
    assertNull(category(arrives("EXAMPLE PERSON")))
    assertEquals("Salary", whatFor.rule("Example Person", Direction.IN)?.category)
    assertNull(whatFor.rule("Example Person", Direction.OUT))
  }

  @Test fun wordsAreFoundInTheMessageOrTheNameAsWholeWordsInARow() {
    val inText = pay("POS 0091", "Shopping", text = "Charged at EXAMPLE-FUEL Station, Clifton")
    val inName = pay("Example Fuel", "Shopping", text = "PKR 1,500 paid")
    val clean = pay("EXF 77", "Shopping", text = "PKR 1,500 paid", label = "Example Fuel Clifton")
    val part = pay("Shop", "Shopping", text = "Examples fuelled")
    val apart = pay("Shop", "Shopping", text = "example of a fuel shop")
    val moneyIn = pay("Example Fuel", "Refund", direction = Direction.IN)
    val rule = words("  example   FUEL ", "Fuel")
    assertEquals(3 to 3, whatFor.reach(rule).let { it.found to it.moves })
    assertNull(whatFor.save(rule, 3))
    assertEquals(listOf("Fuel", "Fuel", "Fuel", "Shopping", "Shopping", "Refund"), listOf(inText, inName, clean, part, apart, moneyIn).map(::category))
    assertEquals("Fuel", category(arrives(null, text = "Debit at Example Fuel")))
    assertNull(category(arrives(null, text = "Debit at Example")))
  }

  @Test fun urduWordsMatchInAnyKeyboardsLetters() {
    val id = pay("Shop", "Other", text = "کرایہ ادا کر دیا")
    assertNull(whatFor.save(words("كرايه", "Rent"), 1))
    assertEquals("Rent", category(id))
  }

  @Test fun aHandPickBeatsANameWhichBeatsWordsAndLongerWordsBeatShorterOnes() {
    whatFor.save(words("example", "Other"), null)
    whatFor.save(words("example mart express", "Groceries"), null)
    whatFor.save(words("mart express", "Travel"), null)
    whatFor.save(name("Example Mart Express Name", "Family"), null)
    assertEquals("Other", category(arrives("x", text = "at Example")))
    assertEquals("Groceries", category(arrives("x", text = "at Example Mart Express")))
    assertEquals("Family", category(arrives("Example Mart Express Name", text = "at Example Mart Express")))
    val hand = arrives("Example Mart Express Name").also { store.setCategory(it, "Health") }
    whatFor.sort(hand)
    assertEquals("Health", category(hand))
  }

  @Test fun wordsNeverMoveWhatANameSortedButANameMovesWhatWordsSorted() {
    val theirs = pay("Example Person", null, now - 9 * day, text = "rent to Example Person")
    whatFor.save(name("Example Person", "Family"), 1)
    val rent = words("rent", "Rent")
    assertEquals(1 to 0, whatFor.reach(rent).let { it.found to it.moves })
    whatFor.save(rent, 0)
    assertEquals("Family", category(theirs))
    val sorted = arrives("Second Person", text = "rent to Second Person")
    assertEquals("Rent", category(sorted))
    assertNull(whatFor.save(name("Second Person", "Education", since = now + 2 * day), 1))
    assertEquals("Education", category(sorted))
  }

  // The bank's text comes first; the AI's clean name for it comes later.
  @Test fun aNameThatArrivesLaterTakesThePaymentFromTheWordsAndTheCleanNameIsKept() {
    whatFor.save(words("example", "Other"), null)
    whatFor.save(name("Clean Person", "Family"), null)
    val id = arrives("XX 1", text = "Example")
    assertEquals("Other", category(id))
    store.setAiDetails(id, "Shopping", "Clean Person")
    assertEquals("Other" to "Clean Person", store.get(id)!!.let { it.category to it.label })
    assertTrue(whatFor.sort(id))
    assertEquals("Family", category(id))
  }

  @Test fun changeMovesWhatTheRuleSortedOrLeavesItForGood() {
    val a = pay("Shop", "Shopping", now - 9 * day, text = "Example Fuel")
    whatFor.save(words("example fuel", "Fuel"), 1)
    val b = arrives("Shop", text = "Example Fuel")
    assertEquals(2, whatFor.reach(words("example fuel", "Transport", since = now + 2 * day)).moves)
    assertNull(whatFor.save(words("example fuel", "Transport", since = now + 2 * day), 2))
    assertEquals(listOf("Transport", "Transport"), listOf(a, b).map(::category))
    assertNull(whatFor.save(words("example fuel", "Travel", since = now + 3 * day), null))
    assertEquals(listOf("Transport", "Transport"), listOf(a, b).map(::category))
    assertEquals("what stayed is the owner's now", 0, whatFor.reach(words("example fuel", "Other", since = now + 4 * day)).moves)
    assertEquals("Travel", category(arrives("Shop", text = "Example Fuel", at = now + 5 * day)))
    assertEquals(1, store.rules().size)
  }

  @Test fun aDeletedRuleLeavesItsPaymentsAndSortsNoMore() {
    val a = pay("Shop", "Shopping", text = "Example Fuel")
    val rule = words("example fuel", "Fuel")
    whatFor.save(rule, 1)
    whatFor.stop(rule)
    assertEquals(emptyList<CategoryRule>(), store.rules())
    assertEquals(Triple("Fuel", true, false), store.get(a)!!.let { Triple(it.category, it.categorySet, it.byRule) })
    assertNull(category(arrives("Shop", text = "Example Fuel")))
  }

  @Test fun aNameThatIsNobodysAndWordsTooShortAreRefused() {
    for (n in listOf("JAZZCASH", "Mobile account", "", "  ")) assertNotNull(n, whatFor.problem(name(n, "Family")))
    assertNull(whatFor.problem(name("Example Person", "Family")))
    for (w in listOf("", " - ", "a", "rs")) assertNull(w, WhatFor.phrase(w))
    assertEquals("example fuel", WhatFor.phrase(" Example-FUEL! "))
    assertNotNull("a money-in category on money out", whatFor.problem(name("Example Person", "Salary")))
  }

  @Test fun theRuleAPaymentWouldGoBackToIsTheNamesThenTheLongestWords() {
    val id = pay("Example Person", "Shopping", text = "rent for the shop")
    assertNull(whatFor.ruleOn(id))
    whatFor.save(words("rent", "Rent"), null)
    whatFor.save(words("rent for the shop", "Education"), null)
    assertEquals("Education", whatFor.ruleOn(id)?.category)
    whatFor.save(name("Example Person", "Family"), null)
    assertEquals("Family", whatFor.ruleOn(id)?.category)
    // "Always: Family" on its own sheet hands it to that rule, though it is older than the rule.
    store.setCategory(id, null)
    assertTrue(whatFor.sort(id, byOwner = true))
    assertEquals("Family", category(id))
  }

  @Test fun aPaymentThatIsReplacedOrFoldedKeepsTheWordsThatSortedIt() {
    whatFor.save(words("example fuel", "Fuel", since = 0), null)
    store.texts[900] = "you paid example fuel"
    val money = AiMoney(Direction.OUT, false, 900_000, "PKR", null, "Example Fuel", "Shopping")
    val t0 = 1_700_000_000_000L
    val ai = ledger.onAi(900, money, Channel.EMAIL, t0)!!
    assertEquals("Fuel" to "example fuel", store.get(ai)!!.let { it.category to it.ruleWords })
    val bank = ledger.onItem(901, "PKR 9000 sent to EXAMPLE FUEL Raast ID PK***0000 from your BAF A/C *4321 on 15-Nov-23 03:13 Tx ID FT0000000000TEST", Channel.SMS, t0 + 60_000)!!
    assertNull(store.get(ai))
    assertEquals(Triple("Fuel", true, "example fuel"), store.get(bank)!!.let { Triple(it.category, it.byRule, it.ruleWords) })
  }
}
