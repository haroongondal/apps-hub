package expo.modules.inflowcore.android

import expo.modules.inflowcore.core.Categories
import expo.modules.inflowcore.core.Channel
import expo.modules.inflowcore.core.Direction
import expo.modules.inflowcore.core.LedgerStore
import expo.modules.inflowcore.core.MemoryLedgerStore
import expo.modules.inflowcore.core.MoneySummary
import expo.modules.inflowcore.core.MoneyTotals
import expo.modules.inflowcore.core.CategoryRule
import expo.modules.inflowcore.core.Txn
import expo.modules.inflowcore.core.WhatFor
import java.io.File
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** "What was this for?" over the made-up month in real SQLite, through SqlLedgerStore's own statements: an answer moves money between categories, never an amount. */
class WhatForSqlTest {
  private val db = SqliteDb.open()
  private val month = MadeUpMonth(db)
  private val store = SqliteLedger(db)
  private val whatFor = WhatFor(store)

  @After fun close() = db.close()

  /** The statements WhatFor uses, as SqlLedgerStore runs them; the rest is not touched here. */
  private class SqliteLedger(private val db: SqliteDb) : LedgerStore by MemoryLedgerStore() {
    private fun txns(where: String, vararg args: Any?): List<Txn> = db.rows(LedgerSql.txns(where), *args).map { r ->
      Txn(
        r[0]!!.toLong(), Direction.valueOf(r[1]!!), r[2]!!.toLong(), r[3]!!, r[4]!!, r[5], r[6], r[7]!!.toLong(), r[8] == "1", r[9] == "1", r[10]?.toLong(),
        r[11]?.split(',')?.map { Channel.valueOf(it) }?.toSet() ?: emptySet(), r[12], r[13], r[14] == "1", r[15] == "1", r[16] == "1", r[17] == "1", r[18],
      )
    }

    override fun get(id: Long) = txns("t.id = ?", id).firstOrNull()
    override fun between(from: Long, to: Long) = txns("t.at >= ? AND t.at < ? ORDER BY t.at, t.id", from, to)
    override fun paidTo(person: String, direction: Direction) = txns(SqlLedgerStore.PAID_TO, person, direction.name)
    override fun setAsked(id: Long) = db.exec(SqlLedgerStore.SET_ASKED, id)
    override fun setCategory(id: Long, category: String?, byRule: Boolean, ruleWords: String?) = (if (category != null) 1L else 0L).let { db.exec(SqlLedgerStore.SET_CATEGORY, category, it, if (byRule) 1L else 0L, ruleWords, it, id) }
    override fun setAiDetails(id: Long, category: String, label: String?) = db.exec(SqlLedgerStore.SET_AI_DETAILS, category, label, id)
    override fun setOwnerLabel(id: Long, label: String?) = db.exec("UPDATE txns SET label = ? WHERE id = ?", label, id)
    override fun namedUnder(counterparty: String, direction: Direction) = txns(SqlLedgerStore.NAMED_UNDER, counterparty, direction.name)
    override fun all() = txns("1 = 1 ORDER BY t.at, t.id")
    override fun sortedByRule(rule: CategoryRule) = SqlLedgerStore.sortedByRuleSql(rule).let { txns(it.sql, *it.array) }
    override fun saying(terms: List<String>) = SqlLedgerStore.sayingSql(terms).let { db.ids(it.sql, *it.array) }.toSet()
    override fun sourceTexts(txnId: Long) = db.rows(SqlLedgerStore.SOURCE_TEXTS, txnId).map { it[0]!! }
    override fun rules() = db.rows(SqlLedgerStore.RULES).map { CategoryRule(it[0]!!, it[1]!!, it[2]!!.toLong(), Direction.valueOf(it[3]!!), it[4] == SqlLedgerStore.WORDS) }
    override fun putRule(rule: CategoryRule) = SqlLedgerStore.putRuleSql(rule).forEach { db.exec(it.sql, *it.array) }
    override fun removeRule(rule: CategoryRule) = SqlLedgerStore.removeRuleSql(rule).forEach { db.exec(it.sql, *it.array) }
  }

  /** Same people, same accounts, same amounts and counts; and the categories, with what is in none, still add up to all money out. */
  private fun onlyCategoriesMoved(before: MoneySummary, after: MoneySummary) {
    assertEquals(before.accounts, after.accounts)
    assertEquals(before.parties, after.parties)
    val rows = month.between(month.from, month.to).filter { !it.own && it.direction == Direction.OUT }
    for (currency in listOf("PKR", "USD")) {
      val unsorted = rows.filter { it.currency == currency && it.category == null }.sumOf { it.amountMinor }
      assertEquals(currency, after.accounts.filter { it.currency == currency }.sumOf { it.moneyOut }, unsorted + after.categories.filter { it.currency == currency }.sumOf { it.total })
    }
  }

  private fun total(m: MoneySummary, category: String) = m.categories.filter { it.category == category && it.currency == "PKR" }.sumOf { it.total }

  @Test fun anAnswerMovesOnePaymentToItsCategoryAndNoTotalChanges() {
    val before = month.moneyTab()
    val asked = whatFor.questions(month.now)
    assertEquals(3, asked.size)
    assertTrue(asked.all { it.txn.category == Categories.TO_PEOPLE && it.txn.at >= month.now - WhatFor.WEEK_MS })
    val q = asked.first()
    whatFor.answer(q.txn.id, "Family")
    val after = month.moneyTab()
    onlyCategoriesMoved(before, after)
    assertEquals(total(before, Categories.TO_PEOPLE) - q.txn.amountMinor, total(after, Categories.TO_PEOPLE))
    assertEquals(total(before, "Family") + q.txn.amountMinor, total(after, "Family"))
    // Answered and put away stay so in the file.
    val next = whatFor.questions(month.now)
    assertTrue(next.none { it.txn.id == q.txn.id })
    whatFor.putAway(next.first().txn.id)
    assertTrue(whatFor.questions(month.now).none { it.txn.id == next.first().txn.id })
    assertEquals(after, month.moneyTab())
  }

  @Test fun yesSortsTheNextPaymentAndTheOlderUnsortedOnesAndNoAmountChanges() {
    month.pay("2026-12-22T09:00", 4_400, "ALI RAZA", null)             // nobody sorted it
    month.pay("2026-12-22T10:00", 5_500, "Ali Raza", "Rent")           // the AI gave it a purpose
    month.pay("2026-12-22T11:00", 6_600, "Ali Raza", "Sent to people")
    val byHand = store.paidTo("ali raza").last().id
    store.setCategory(byHand, "Health")                                // the owner did
    month.pay("2026-12-27T16:00", 7_700, "Ali Raza", "Sent to people")
    val q = whatFor.questions(month.now).first()
    assertEquals("Ali Raza", q.name)
    val before = month.moneyTab()
    whatFor.answer(q.txn.id, "Family")
    val unsorted = store.paidTo("ali raza").count { !it.categorySet && it.category in setOf(null, Categories.TO_PEOPLE) }
    assertEquals(unsorted, whatFor.older(q.txn.id))
    assertTrue("$unsorted", unsorted > 5)
    assertNull(whatFor.remember(q.txn.id, unsorted, month.now))
    onlyCategoriesMoved(before, month.moneyTab())
    val rows = store.paidTo("ali raza")
    assertEquals(mapOf("Family" to unsorted + 1, "Rent" to 1, "Health" to 1), rows.groupingBy { it.category }.eachCount())
    assertEquals(rows.filter { it.category == "Family" }.sumOf { it.amountMinor }, total(month.moneyTab(), "Family"))
    assertEquals("the others keep theirs", total(before, Categories.TO_PEOPLE) - rows.filter { it.byRule && it.id != q.txn.id }.sumOf { it.amountMinor } - q.txn.amountMinor + 4_400, total(month.moneyTab(), Categories.TO_PEOPLE))
    assertTrue(whatFor.questions(month.now).none { it.name.equals("Ali Raza", ignoreCase = true) })
    // The next payment, as the bank writes it.
    month.pay("2026-12-27T17:10", 8_800, "ALI RAZA", null)
    val next = store.paidTo("ali raza").last()
    val again = month.moneyTab()
    assertTrue(whatFor.sort(next.id))
    assertEquals(next.copy(category = "Family", categorySet = true, byRule = true), store.get(next.id))
    onlyCategoriesMoved(again, month.moneyTab())
    // The AI's later reading changes neither the category nor the name.
    store.setAiDetails(next.id, "Shopping", "Somebody Else")
    assertEquals("Family" to null, store.get(next.id)!!.let { it.category to it.label })
  }

  @Test fun changeAndStopMoveNoAmountEither() {
    val q = whatFor.questions(month.now).first { it.name == "Sana Malik" }
    whatFor.answer(q.txn.id, "Food & dining")
    whatFor.remember(q.txn.id, whatFor.older(q.txn.id), month.now)
    val before = month.moneyTab()
    val theirs = store.paidTo("sana malik")
    assertTrue(theirs.size > 5 && theirs.all { it.byRule })
    // One of them is marked as an own transfer: it is in no total, and still the rule's.
    val own = theirs.first().id
    db.exec("UPDATE txns SET own = 1 WHERE id = ?", own)
    val without = month.moneyTab()
    CategoryRule("sana malik", "Family", month.now).let { assertNull(whatFor.save(it, whatFor.reach(it).moves)) }
    assertEquals("Family", store.get(own)!!.category)
    onlyCategoriesMoved(without, month.moneyTab())
    db.exec("UPDATE txns SET own = 0 WHERE id = ?", own)
    val changed = month.moneyTab()
    onlyCategoriesMoved(before, changed)
    assertEquals(theirs.sumOf { it.amountMinor }, total(changed, "Family"))
    assertEquals("Family", whatFor.rule("Sana Malik")?.category)
    whatFor.stop(whatFor.rule("Sana Malik")!!)
    assertEquals(changed, month.moneyTab())
    assertEquals(emptyList<CategoryRule>(), store.rules())
    assertTrue(store.paidTo("sana malik").all { it.category == "Family" && it.categorySet && !it.byRule })
  }

  @Test fun aPersonIsTheMoneyTabsRowInAnySpelling() {
    month.pay("2026-12-20T10:00", 5_000, "ALI RAZA", "Family")
    val row = MoneyTotals.of(month.between(month.from, month.to)).parties.single { it.name.equals("Ali Raza", ignoreCase = true) }
    assertEquals(row.count, store.paidTo("ali raza").size)
    assertEquals(row.moneyOut, store.paidTo("ali raza").sumOf { it.amountMinor })
  }

  @Test fun aWordsRuleMovesWhatItSaidAndNoAmountChangesInAndOut() {
    db.exec("UPDATE items SET search = lower(text)")
    val before = month.moneyTab()
    val rule = CategoryRule("khan store", "Education", month.now, words = true)
    val reach = whatFor.reach(rule)
    assertEquals(3 to 3, reach.found to reach.moves)   // two spellings, and the branch with one more word
    assertEquals(4, whatFor.reach(rule.copy(match = "khan")).found + whatFor.reach(rule.copy(match = "khan", direction = Direction.IN, category = "Refund")).found)
    assertEquals("a wrong number moves nothing", 3, whatFor.save(rule, 4))
    assertEquals(before, month.moneyTab())
    assertNull(whatFor.save(rule, 3))
    val after = month.moneyTab()
    onlyCategoriesMoved(before, after)
    assertEquals(250_000L + 125_050 + 99_900, total(after, "Education"))
    assertEquals(3, store.sortedByRule(rule).size)
    assertEquals(listOf(rule), store.rules())
    // The same words for money in are a second rule, and each goes by itself.
    val moneyIn = rule.copy(direction = Direction.IN, category = "Other income")
    assertNull(whatFor.save(moneyIn, whatFor.reach(moneyIn).moves))
    assertEquals(2, store.rules().size)
    whatFor.stop(moneyIn)
    assertEquals(listOf(rule), store.rules())
    // The next one, as it comes in, and the AI's clean name for it is kept.
    month.pay("2026-12-27T17:20", 1_100, "KHAN STORE 0091", null)
    db.exec("UPDATE items SET search = lower(text)")
    val next = store.all().last { it.amountMinor == 1_100L }.id
    assertTrue(whatFor.sort(next))
    store.setAiDetails(next, "Shopping", "Khan Store")
    assertEquals(Triple("Education", "khan store", "Khan Store"), store.get(next)!!.let { Triple(it.category, it.ruleWords, it.label) })
  }

  // An older Inflow put back on this file knows only person_rules, so it holds the same people, and nobody the owner stopped.
  @Test fun thePeopleAnOlderInflowWouldReadAreTheOnesRemembered() {
    fun old() = db.rows("SELECT person, category FROM person_rules ORDER BY person")
    val sana = CategoryRule("sana malik", "Family", month.now)
    whatFor.save(sana, null)
    whatFor.save(CategoryRule("ali raza", "Rent", month.now), null)
    whatFor.save(CategoryRule("ali raza", "Education", month.now), null)
    whatFor.save(CategoryRule("example employer", "Salary", month.now, Direction.IN), null)
    whatFor.save(CategoryRule("khan store", "Travel", month.now, words = true), null)
    assertEquals(listOf(listOf<String?>("ali raza", "Education"), listOf<String?>("sana malik", "Family")), old())
    whatFor.stop(sana)
    assertEquals(listOf(listOf<String?>("ali raza", "Education")), old())
  }

  // Who the owner pays, and for what: no export, share, widget, notification or AI request may read it, so no other file may even name it.
  @Test fun onlyTheLedgerReadsTheRememberedPeople() {
    val users = File("src/main/java").walk().filter { it.isFile && it.extension == "kt" && Regex("person_rules|category_rules|rule_words").containsMatchIn(it.readText()) }.map { it.name }.toSet()
    assertEquals("$users", setOf("InflowSchema.kt", "ItemSql.kt", "SqlLedgerStore.kt"), users)   // ItemSql: the ledger's own row reader
  }
}
