package expo.modules.inflowcore.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Money's "What was this for?". Every name here is made up. */
class WhatForTest {
  private val day = 86_400_000L
  private val now = 1_800_000_000_000L
  private val store = MemoryLedgerStore()
  private val whatFor = WhatFor(store)

  private fun pay(
    name: String?, category: String? = Categories.TO_PEOPLE, at: Long = now - day, direction: Direction = Direction.OUT, own: Boolean = false, label: String? = null, minor: Long = 150_000,
  ): Long = store.add(Parsed(direction, minor, "PKR", "Alfalah 4321", name, null), at, own).also { if (category != null) store.setAiDetails(it, category, label) }

  private fun asked() = whatFor.questions(now).map { it.txn.id }

  @Test fun itAsksAboutTheNewestThreePaymentsToPeopleOfTheLastWeek() {
    val old = pay("Example Person", at = now - 8 * day)
    val a = pay("Example Person", at = now - 6 * day)
    val b = pay("Second Person", at = now - 3 * day)
    val c = pay("EXAMPLE PERSON", at = now - 2 * day)
    val d = pay("Third Person", at = now - day)
    assertEquals(listOf(d, c, b), asked())
    whatFor.putAway(d)
    assertEquals(listOf(c, b, a), asked())
    assertFalse(old in asked())
  }

  @Test fun itNeverAsksAboutShopsMoneyInOwnTransfersOrAPaymentWithNoRealName() {
    pay("Example Shop", "Groceries")
    pay("Not Sorted Yet", category = null)   // a person or a shop: the AI has not said
    pay("Example Person", "Received from people", direction = Direction.IN)
    pay("Own Name", own = true)
    pay(null)
    pay("Funds Transfer")
    assertEquals(emptyList<Long>(), asked())
  }

  @Test fun aTapSortsThatPaymentAndNothingElseAboutItChanges() {
    val id = pay("Example Person", label = "Example Person")
    val before = store.get(id)!!
    whatFor.answer(id, "Family")
    assertEquals(before.copy(category = "Family", categorySet = true, asked = true), store.get(id))
    assertEquals(emptyList<Long>(), asked())
  }

  @Test fun nothingAsksTwiceEvenWhenTheAnswerIsTakenBack() {
    val away = pay("Example Person")
    val answered = pay("Second Person")
    whatFor.putAway(away)
    whatFor.answer(answered, "Rent")
    assertNull(store.get(away)!!.category.takeIf { it != Categories.TO_PEOPLE })
    store.setCategory(answered, null)   // "Let the AI choose" on the payment's own sheet
    store.setAiDetails(answered, Categories.TO_PEOPLE, null)
    assertEquals(emptyList<Long>(), asked())
  }

  @Test fun aCategoryTheOwnerPickedOnThePaymentsSheetIsAnAnswer() {
    val id = pay("Example Person")
    store.setCategory(id, Categories.TO_PEOPLE)
    assertEquals(emptyList<Long>(), asked())
  }

  @Test fun theCategoryUsedLastForThatPersonIsTheFirstButton() {
    pay("Example Person", "Health", at = now - 40 * day)
    pay("example person", "Rent", at = now - 20 * day)
    pay("Example Person", "Received from people", at = now - 10 * day, direction = Direction.IN)
    pay("Example Person", "Education", at = now - 5 * day, own = true)
    pay("Example Person")
    pay("New Person", at = now - 2 * day)
    pay("Third Person", "Charity", at = now - 9 * day)
    pay("Third Person", at = now - 3 * day)
    assertEquals(
      listOf(
        "Example Person" to listOf("Rent", "Food & dining", "Family", "Transport"),
        "New Person" to listOf("Food & dining", "Family", "Rent", "Transport"),
        "Third Person" to listOf("Charity", "Food & dining", "Family", "Rent", "Transport"),
      ),
      whatFor.questions(now).map { it.name to it.choices },
    )
    assertTrue(whatFor.questions(now).flatMap { it.choices }.all { it in Categories.OUT })
  }

  // The AI's row can come first and be answered; the bank's own text then takes its place.
  @Test fun thePaymentThatTakesAnAnsweredOnesPlaceIsNotAskedAboutAgain() {
    val ledger = Ledger(store, { null })
    val min = 60_000L
    val t0 = 1_700_000_000_000L
    val sms = "PKR 12000 sent to SAMPLE PERSON Raast ID PK***0000 from your BAF A/C *4321 on 15-Nov-23 03:13 Tx ID FT0000000000TEST"
    val money = AiMoney(Direction.OUT, false, 1_200_000, "PKR", null, "Sample Person", Categories.TO_PEOPLE)
    val folded = ledger.onAi(1, money, Channel.EMAIL, t0)!!
    whatFor.putAway(folded)
    val bank = ledger.onItem(2, sms, Channel.SMS, t0 + 16 * min)!!
    assertNull(store.get(folded))
    assertTrue(store.get(bank)!!.asked)
    // The same message read by a pattern after the AI: the row is replaced.
    val replaced = ledger.onAi(3, money.copy(amountMinor = 900_000), Channel.SMS, t0)!!
    whatFor.putAway(replaced)
    val again = ledger.onItem(3, sms.replace("12000", "9000").replace("TEST", "MORE"), Channel.SMS, t0)!!
    assertNull(store.get(replaced).takeIf { replaced != again })
    assertTrue(store.get(again)!!.asked)
    assertEquals(emptyList<Long>(), whatFor.questions(t0 + 20 * min).map { it.txn.id })
  }

  // ---- "Remember for Example Person?"

  private val min = 60_000L
  private val t0 = 1_700_000_000_000L   // 15 November 2023, 03:13 in Pakistan
  private val ledger = Ledger(store, { null })
  private var nextItem = 100L

  private fun sms(name: String, amount: Int, tx: String = "FT00000000000$amount") = "PKR $amount sent to $name Raast ID PK***0000 from your BAF A/C *4321 on 15-Nov-23 03:13 Tx ID $tx"
  private fun arrives(name: String, amount: Int, at: Long = t0) = ledger.onItem(nextItem++, sms(name, amount), Channel.SMS, at)!!
  private fun aiReads(name: String, minor: Long, category: String, channel: Channel = Channel.EMAIL, at: Long = t0, item: Long = nextItem++) =
    ledger.onAi(item, AiMoney(Direction.OUT, false, minor, "PKR", null, name, category), channel, at)!!

  /** The owner answered a payment to [name] and said Yes, an hour before t0. */
  private fun remembered(name: String, category: String, label: String? = null): Long {
    val id = pay(name, at = t0 - 60 * min, label = label)
    whatFor.answer(id, category)
    assertNull(whatFor.remember(id, whatFor.older(id), t0 - 60 * min))
    return id
  }

  /** "Change" on their page, then "Move N older" for as many as it says. */
  private fun change(name: String, category: String) = CategoryRule(MoneyTotals.fold(name), category, t0).let { assertNull(whatFor.save(it, whatFor.reach(it).moves)) }
  private fun stop(name: String) = whatFor.stop(whatFor.rule(name)!!)

  private fun sorted(id: Long) = store.get(id)!!.let { Triple(it.category, it.categorySet, it.byRule) }
  private val family = Triple("Family", true, true)

  @Test fun yesSortsTheNextPaymentByItselfAndJustThisOnceDoesNot() {
    val once = pay("Second Person", at = t0 - 60 * min)
    whatFor.answer(once, "Rent")
    remembered("Example Person", "Family")
    assertEquals(family, sorted(arrives("EXAMPLE PERSON", 9_000)))
    assertEquals(Triple(null, false, false), sorted(arrives("SECOND PERSON", 8_000)))
  }

  @Test fun yesSortsOlderPaymentsNobodySortedAndNoOthers() {
    val unread = pay("EXAMPLE PERSON", category = null, at = t0 - 90 * day)
    val toPeople = pay("Example Person", at = t0 - 60 * day)
    val away = pay("Example Person", at = t0 - 30 * day).also(whatFor::putAway)
    val byAi = pay("Example Person", "Rent", at = t0 - 20 * day)
    val byHand = pay("Example Person", at = t0 - 10 * day).also { store.setCategory(it, "Health") }
    val leftThere = pay("Example Person", at = t0 - 9 * day).also { store.setCategory(it, Categories.TO_PEOPLE) }
    val received = pay("Example Person", "Received from people", at = t0 - 8 * day, direction = Direction.IN)
    val own = pay("Example Person", at = t0 - 7 * day, own = true)
    val other = pay("Example Person Two", at = t0 - 6 * day)
    val untouched = listOf(byAi, byHand, leftThere, received, own, other).associateWith { store.get(it) }
    val before = store.all().map { it.copy(category = null, categorySet = false, byRule = false, asked = false) }
    val id = pay("Example Person", at = t0 - 60 * min)
    whatFor.answer(id, "Family")
    assertEquals(3, whatFor.older(id))
    assertNull(whatFor.remember(id, 3, t0))
    for (t in listOf(unread, toPeople, away, id)) assertEquals(family, sorted(t))
    untouched.forEach { (t, was) -> assertEquals(was, store.get(t)) }
    assertEquals("nothing but the category moved", before, store.all().filter { it.id != id }.map { it.copy(category = null, categorySet = false, byRule = false, asked = false) })
  }

  // The AI gives a clean name; a payment that just came in has only the bank's spelling.
  @Test fun theBanksSpellingOfARememberedPersonIsThatPersonAndStaysOneRow() {
    remembered("EXAMPLE PERSON KHAN", "Family", label = "Example Person")
    val id = arrives("Example Person Khan", 9_000)
    assertEquals(family, sorted(id))
    assertEquals("Example Person", store.get(id)!!.label)
    assertEquals("Example Person", store.get(arrives("EXAMPLE PERSON", 8_000))!!.label)
    assertEquals(1, MoneyTotals.of(store.all()).parties.size)
  }

  @Test fun aBankNameThatIsMoreThanOnePersonIsLeftToTheAi() {
    remembered("SHARED NAME", "Family", label = "Example Person")
    pay("SHARED NAME", "Rent", at = t0 - 30 * min, label = "Second Person")
    remembered("JAZZCASH", "Rent", label = "Third Person")   // the owner's name for one payment through a wallet
    assertEquals(Triple(null, false, false), sorted(arrives("SHARED NAME", 9_000)))
    assertEquals(Triple(null, false, false), sorted(arrives("JAZZCASH", 8_000)))
  }

  @Test fun aHandChoiceIsNeverChangedByTheRuleAndTakingItBackGoesToTheRule() {
    remembered("Example Person", "Family")
    val id = arrives("EXAMPLE PERSON", 9_000)
    store.setCategory(id, "Health")
    assertFalse(whatFor.sort(id))
    aiReads("Example Person", 900_000, Categories.TO_PEOPLE)
    assertEquals(Triple("Health", true, false), sorted(id))
    store.setCategory(id, null)
    assertTrue(whatFor.sort(id, byOwner = true))
    assertEquals(family, sorted(id))
  }

  @Test fun theAisReadingOfANewPaymentGivesWayToTheRuleHoweverItArrives() {
    remembered("Example Person", "Family")
    // Only the AI read it, and it guessed.
    assertEquals(family, sorted(aiReads("Example Person", 700_000, "Rent")))
    // The bank's text has no name; the AI's reading of the bank's email brings it.
    val nameless = ledger.onItem(nextItem++, "Dear Customer,\nPKR 5,000.00 Debited from your A/C: 0123-1***4321 on 15-Nov-23 at 03:13:20 Bal: Reply with AB", Channel.SMS, t0)!!
    assertEquals(Triple(null, false, false), sorted(nameless))
    assertEquals(nameless, aiReads("Example Person", 500_000, "Rent"))
    assertEquals(family, sorted(nameless))
    // A payment from before the owner said so keeps the purpose the AI gives it.
    assertEquals(Triple("Rent", false, false), sorted(aiReads("Example Person", 300_000, "Rent", at = t0 - 20 * day)))
  }

  @Test fun theRulesMarkGoesWithAPaymentThatIsReplacedOrFolded() {
    remembered("Example Person", "Family")
    val email = aiReads("Example Person", 900_000, "Rent", at = t0 - 5 * min)
    assertEquals(family, sorted(email))
    val bank = arrives("EXAMPLE PERSON", 9_000, t0)
    assertNull(store.get(email))
    assertEquals(family, sorted(bank))
    // A hand choice on the row that goes wins over the rule on the one that stays.
    val second = aiReads("Example Person", 800_000, "Rent", at = t0 - 5 * min)
    store.setCategory(second, "Health")
    assertEquals(Triple("Health", true, false), sorted(arrives("EXAMPLE PERSON", 8_000, t0)))
  }

  @Test fun aPaymentThatBecomesTheirsIsSorted() {
    remembered("Example Person", "Family")
    val renamed = arrives("SOME CODE 77", 9_000)
    ledger.editLabel(renamed, "Example Person")
    assertEquals(family, sorted(renamed))
    val own = arrives("Example Person", 8_000).also { store.setCategory(it, null); store.setOwn(it, true, false, null) }
    ledger.setOwnTransfer(own, false)
    assertEquals(family, sorted(own))
  }

  // ---- the person's page: Always, Change, Stop

  @Test fun thePersonsPageShowsTheirCategoryInAnySpelling() {
    remembered("Example Person", "Family")
    assertEquals("Family", whatFor.rule("EXAMPLE PERSON")?.category)
    assertNull(whatFor.rule("Example Person Two"))
  }

  @Test fun changeMovesWhatTheRuleSortedAndNothingTheOwnerSorted() {
    val older = pay("Example Person", at = t0 - 60 * day)
    val byAi = pay("Example Person", "Rent", at = t0 - 20 * day)
    val answered = remembered("Example Person", "Food & dining")   // a slip of the finger
    val byHand = arrives("EXAMPLE PERSON", 9_000).also { store.setCategory(it, "Food & dining") }
    assertEquals("the rule's two and the AI's one", 3, whatFor.reach(CategoryRule("example person", "Family", t0)).moves)
    change("EXAMPLE PERSON", "Family")
    assertEquals(family, sorted(older))
    assertEquals(family, sorted(answered))
    assertEquals(Triple("Food & dining", true, false), sorted(byHand))
    assertEquals("counted before the tap, so it moves too", family, sorted(byAi))
    assertEquals(family, sorted(arrives("EXAMPLE PERSON", 8_000)))
    assertEquals(1, store.rules().size)
  }

  @Test fun stopLeavesOldPaymentsAsTheyAreAndTheNextOneIsAskedAboutAgain() {
    val older = pay("Example Person", at = t0 - 2 * day)
    val answered = remembered("Example Person", "Family")
    stop("EXAMPLE PERSON")
    assertNull(whatFor.rule("Example Person"))
    val next = arrives("EXAMPLE PERSON", 9_000)
    assertEquals(Triple(null, false, false), sorted(next))
    store.setAiDetails(next, Categories.TO_PEOPLE, null)
    assertEquals(listOf(next), whatFor.questions(t0 + min).map { it.txn.id })
    // They are sorted now: another Yes, for another category, is about the payments after it.
    whatFor.answer(next, "Rent")
    whatFor.remember(next, 0, t0 + min)
    for (t in listOf(older, answered)) assertEquals(Triple("Family", true, false), sorted(t))
    assertEquals(Triple("Rent", true, true), sorted(next))
  }

  // ---- names that are not one person (rules review, 2026-12-28)

  @Test fun aWalletOrBankNameIsNeverAPerson() {
    val wallet = pay("JAZZCASH")
    val spelled = pay("EASYPAISA 0091", at = now - 2 * day, label = "Easy Paisa")
    pay("NayaPay", at = now - 3 * day)
    assertEquals(emptyList<Long>(), asked())
    for (id in listOf(wallet, spelled)) {
      whatFor.answer(id, "Family")
      whatFor.remember(id, 0, t0 - min)
    }
    assertEquals(emptyList<CategoryRule>(), store.rules())
    // Not even with a rule under that name.
    store.putRule(CategoryRule("jazzcash", "Family", t0 - min))
    assertEquals(Triple(null, false, false), sorted(arrives("JAZZCASH", 9_000)))
  }

  /** Words banks write where a name goes; whoever else is paid through the same one would be sorted with them. */
  private val generic = listOf(
    "MOBILE", "ACCOUNT", "ACCT", "A/C", "WALLET", "TRANSFER", "PAYMENT", "CUSTOMER", "USER", "FUNDS", "RAAST", "IBFT", "FT", "P2P", "POS", "QR",
    "MOBILE ACCOUNT", "JAZZCASH MOBILE ACCOUNT", "Jazz Cash Mobile Account", "EASYPAISA WALLET", "MOBILE A/C", "NAYAPAY ACCT", "RAAST P2P FT",
    "IBFT FUNDS TRANSFER", "QR PAYMENT", "BANK ACCOUNT", "ALFALAH WALLET", "MUCBPKKKRTG ACCOUNT", "WALLET USER", "MOBILE ACCOUNT 0091",
  )

  @Test fun aNameOfOnlyGenericWordsIsNobodySoItIsNeverAskedAboutOrRemembered() {
    for (name in generic) {
      val id = pay(name)
      assertEquals(name, emptyList<Long>(), asked())
      whatFor.answer(id, "Family")
      whatFor.remember(id, 0, now)
      assertEquals(name, emptyList<CategoryRule>(), store.rules())
    }
  }

  @Test fun aGenericNameAlreadyRememberedSortsNothing() {
    for (name in generic) {
      store.putRule(CategoryRule(MoneyTotals.fold(name), "Family", now - 2 * day))
      val id = pay(name, category = null)
      assertFalse(name, whatFor.sort(id))
      whatFor.sortWaiting()
      assertEquals(name, Triple(null, false, false), sorted(id))
    }
  }

  @Test fun aRealNameBesideAGenericWordIsStillThatPerson() {
    val names = listOf("Example Person mobile account", "JAZZCASH EXAMPLE PERSON", "Example A/C", "Example Person MUCBPKKKRTG", "Sana PK Tester", "03000000000")
    for (name in names) {
      val id = pay(name)
      assertEquals(name, listOf(id), asked())
      whatFor.answer(id, "Family")
      assertNull(name, whatFor.remember(id, 0, now - 2 * day))
      val next = pay(name, category = null)
      assertTrue(name, whatFor.sort(next))
      assertEquals(name, family, sorted(next))
    }
  }

  @Test fun oneNamedPaymentNeverClaimsABankSpellingThatCanBeOthers() {
    for (spelling in listOf("MOBILE ACCOUNT", "RAAST P2P", "EXAMPLE PERS", "EXAMPLEPERSON", "PERSON 0091")) {
      remembered(spelling, "Family", label = "Example Person")
      val before = MoneyTotals.of(store.all()).parties.filter { it.name == "Example Person" }
      val id = arrives(spelling, 9_000 + spelling.length)
      assertEquals(spelling, Triple(null, false, false), sorted(id))
      assertNull(spelling, store.get(id)!!.label)
      assertEquals(spelling, before, MoneyTotals.of(store.all()).parties.filter { it.name == "Example Person" })
    }
    // Cut short by the bank, but the AI then says who it is: theirs, and the rule sorts it.
    val cut = arrives("EXAMPLE PERS", 7_000)
    store.setAiDetails(cut, Categories.TO_PEOPLE, "Example Person")
    assertTrue(whatFor.sort(cut))
    assertEquals(family, sorted(cut))
  }

  // ---- the count told before the Yes is what moves, no more and no less

  private fun byRule() = store.all().filter { it.byRule }.map { it.id }.toSet()

  @Test fun nothingOlderMovesAfterTheYesWhateverTheAiSaysLater() {
    val theirs = pay("Example Person", at = t0 - 20 * day, label = "Example Person")
    val otherSpelling = pay("EXAMPLE PERSON KHAN", category = null, at = t0 - 10 * day)
    pay("EXAMPLE PERSON KHAN", "Rent", at = t0 - 9 * day, label = "Example Person")
    val nameless = pay(null, category = null, at = t0 - 8 * day)
    val id = pay("Example Person", at = t0 - 60 * min, label = "Example Person")
    whatFor.answer(id, "Family")
    val told = whatFor.older(id)
    assertEquals(1, told)
    assertNull(whatFor.remember(id, told, t0))
    assertEquals(setOf(theirs, id), byRule())
    // The next AI run: what waits is looked at before it is sent, and the AI names both.
    whatFor.sortWaiting()
    for (t in listOf(otherSpelling, nameless)) {
      store.setAiDetails(t, Categories.TO_PEOPLE, "Example Person")
      whatFor.sort(t)
    }
    assertEquals(setOf(theirs, id), byRule())
    assertEquals(Categories.TO_PEOPLE, store.get(otherSpelling)!!.category)
  }

  @Test fun aYesAfterTheCountChangedMovesNothingAndGivesTheNewCount() {
    val older = pay("Example Person", at = t0 - 20 * day)
    val id = pay("Example Person", at = t0 - 60 * min)
    whatFor.answer(id, "Family")
    val told = whatFor.older(id)
    val late = pay("Example Person", at = t0 - 30 * day)   // the AI ran while the question was on the screen
    val before = store.all()
    assertEquals(told + 1, whatFor.remember(id, told, t0))
    assertEquals(before, store.all())
    assertEquals(emptyList<CategoryRule>(), store.rules())
    assertNull(whatFor.remember(id, told + 1, t0))
    assertEquals(setOf(older, late, id), byRule())
  }

  @Test fun aSecondYesWithAnotherCategoryLeavesWhatTheFirstOneSorted() {
    val older = pay("Example Person", at = t0 - 20 * day)
    val first = remembered("Example Person", "Family")
    val late = pay("Example Person", at = t0 - 5 * day)   // an old payment the AI named after the Yes, so it is asked about
    whatFor.answer(late, "Rent")
    assertEquals(0, whatFor.older(late))
    assertNull(whatFor.remember(late, 0, t0))
    for (t in listOf(older, first)) assertEquals("Family", store.get(t)!!.category)
    assertEquals(setOf(late), byRule())
    assertEquals("Rent", whatFor.rule("Example Person")?.category)
  }

  // ---- renamed, and own transfers

  @Test fun aSortedPaymentTheOwnerRenamesLeavesTheFirstPersonsRule() {
    remembered("Example Person", "Family")
    remembered("Second Person", "Rent")
    val a = arrives("EXAMPLE PERSON", 9_000)
    val b = arrives("EXAMPLE PERSON", 8_000)
    val c = arrives("EXAMPLE PERSON", 7_000)
    ledger.editLabel(a, "Second Person")
    assertEquals(Triple("Rent", true, true), sorted(a))
    // Nobody remembered: it keeps the category, and no rule moves it any more.
    ledger.editLabel(b, "Example Shop")
    assertEquals(Triple("Family", true, false), sorted(b))
    ledger.editLabel(c, "example person")   // another spelling of the same person
    assertEquals(family, sorted(c))
    change("Example Person", "Education")
    assertEquals(listOf("Rent", "Family", "Education"), listOf(a, b, c).map { store.get(it)!!.category })
  }

  @Test fun changeAndStopReachAPaymentMarkedAsAnOwnTransfer() {
    remembered("Example Person", "Family")
    val id = arrives("EXAMPLE PERSON", 9_000)
    ledger.setOwnTransfer(id, true)
    change("Example Person", "Education")
    ledger.setOwnTransfer(id, false)
    assertEquals(Triple("Education", true, true), sorted(id))
    ledger.setOwnTransfer(id, true)
    stop("Example Person")
    ledger.setOwnTransfer(id, false)
    assertEquals(Triple("Education", true, false), sorted(id))
  }

  @Test fun changeOnlyFromNowOnLeavesEveryOlderPayment() {
    val answered = remembered("Example Person", "Family")
    val late = pay("Example Person", at = t0 - 5 * day)   // older, named after the Yes: the rule never sorted it
    assertNull(whatFor.save(CategoryRule("example person", "Education", t0), null))
    assertEquals(Triple(Categories.TO_PEOPLE, false, false), sorted(late))
    assertEquals(Triple("Family", true, false), sorted(answered))
    assertEquals(Triple("Education", true, true), sorted(arrives("EXAMPLE PERSON", 9_000)))
  }
}
