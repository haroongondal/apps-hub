package expo.modules.inflowcore.core

import java.time.LocalDateTime
import java.time.ZoneId
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class LooksPaidTest {
  private val zone = ZoneId.of("Asia/Karachi")
  private fun at(s: String) = LocalDateTime.parse(s).atZone(zone).toInstant().toEpochMilli()
  private val day = 86_400_000L
  private val due = at("2026-11-20T00:00")

  private fun bill(id: Long = 1, minor: Long = 450_000, dueAt: Long? = due, state: SuggestionState = SuggestionState.WAITING, kind: SuggestionKind = SuggestionKind.BILL) =
    Suggestion(id, kind, "Bill due 20 Nov", 10, dueAt, if (kind == SuggestionKind.BILL) "bill:$minor:2026-11-20" else "event:$dueAt:x", state, 0, 0, due + 3 * day)

  private fun txn(id: Long, minor: Long = 450_000, at: Long = due, dir: Direction = Direction.OUT, own: Boolean = false, currency: String = "PKR") =
    Txn(id, dir, minor, currency, "HBL ****1234", "K-Electric", null, at, own, false, null, setOf(Channel.SMS))

  private fun ledger(vararg t: Txn): (Long, Long) -> List<Txn> = { from, to -> t.filter { it.at >= from && it.at < to } }

  @Test fun theSameAmountOutWithinSevenDaysOfTheDueDateIsAMatch() {
    for (when_ in listOf(due, due - 7 * day, due + 7 * day, due - 2 * day, due + 3 * day + 5)) {
      val hints = LooksPaid.hints(listOf(bill()), ledger(txn(5, at = when_)), null)
      assertEquals("$when_", listOf(PaidHint(1, 5, 450_000, "PKR", when_)), hints)
    }
  }

  @Test fun nearMissesAreNoMatch() {
    val misses = mapOf(
      "another amount" to txn(5, minor = 450_100),
      "8 days before" to txn(5, at = due - 8 * day),
      "8 days after" to txn(5, at = due + 8 * day),
      "just past 7 days" to txn(5, at = due + 7 * day + 1),
      "an own transfer" to txn(5, own = true),
      "money in" to txn(5, dir = Direction.IN),
    )
    for ((why, t) in misses) {
      assertEquals(why, emptyList<PaidHint>(), LooksPaid.hints(listOf(bill()), ledger(t), null))
      assertNull(why, LooksPaid.match(bill(), listOf(t), emptySet()))
    }
  }

  @Test fun onlyWaitingBillsWithAnAmountAndADueDateAsk() {
    val t = listOf(txn(5))
    assertNull(LooksPaid.match(bill(state = SuggestionState.STARTED), t, emptySet()))
    assertNull(LooksPaid.match(bill(state = SuggestionState.DONE), t, emptySet()))
    assertNull(LooksPaid.match(bill(state = SuggestionState.SKIPPED), t, emptySet()))
    assertNull(LooksPaid.match(bill(dueAt = null), t, emptySet()))
    assertNull(LooksPaid.match(bill(kind = SuggestionKind.EVENT), t, emptySet()))
    assertNull("no number in the bill text: the key holds 0", LooksPaid.match(bill(minor = 0), listOf(txn(5, minor = 0)), emptySet()))
    assertEquals(450_000L, LooksPaid.billMinor("bill:450000:2026-11-20"))
    for (bad in listOf("bill:0:2026-11-20", "bill:x:2026-11-20", "event:450000:x", "bill:450000", "")) assertNull(bad, LooksPaid.billMinor(bad))
  }

  @Test fun theClosestPaymentIsOfferedAndEachBillGetsOneHint() {
    val hints = LooksPaid.hints(
      listOf(bill(1), bill(2, minor = 99_900), bill(3, minor = 12_300)),
      ledger(txn(5, at = due - 5 * day), txn(6, at = due + day), txn(7, minor = 99_900, at = due - day), txn(8, minor = 99_900, at = due + day)),
      null,
    )
    assertEquals(listOf(1L to 6L, 2L to 7L), hints.map { it.suggestionId to it.txnId })   // a tie goes to the lower id
  }

  @Test fun notYetHidesThatOneTransactionOnlyAndNothingIsEverClosed() {
    val waiting = listOf(bill(1))
    val l = ledger(txn(5, at = due + day), txn(6, at = due - 3 * day))
    assertEquals(5L, LooksPaid.hints(waiting, l, null).single().txnId)
    val meta = LooksPaid.notYet(null, 1, 5, setOf(1L))
    assertEquals("1:5", meta)
    assertEquals("the next match is still offered", 6L, LooksPaid.hints(waiting, l, meta).single().txnId)
    val both = LooksPaid.notYet(meta, 1, 6, setOf(1L))
    assertEquals(emptyList<PaidHint>(), LooksPaid.hints(waiting, l, both))
    // Not yet on bill 1 does not hide the same payment for another bill.
    assertEquals(listOf(2L to 5L), LooksPaid.hints(listOf(bill(2)), l, both).map { it.suggestionId to it.txnId })
    // The hint never moves a bill: it is still the same waiting suggestion.
    assertEquals(SuggestionState.WAITING, waiting.single().state)
  }

  @Test fun theNotYetListForgetsBillsNoLongerWaitingStaysBoundedAndReadsJunkAsNothing() {
    assertEquals("2:9", LooksPaid.notYet("1:5,1:6", 2, 9, setOf(2L)))
    assertEquals("1:5,1:6", LooksPaid.notYet("1:5,1:6", 1, 6, setOf(1L)))
    val many = (1L..300L).fold(null as String?) { m, i -> LooksPaid.notYet(m, i, i, (1L..300L).toSet()) }!!
    assertEquals(LooksPaid.MAX_NOT_YET, LooksPaid.parse(many).size)
    assertTrue(LooksPaid.parse(many).contains("300:300"))
    assertFalse(LooksPaid.parse(many).contains("1:1"))
    assertEquals(setOf("3:4"), LooksPaid.parse("junk, 3:4 ,:5,6:,a:b,7:8:9"))
    assertEquals(emptySet<String>(), LooksPaid.parse(null))
  }

  @Test fun aDebitInAnotherCurrencyIsNoMatch() {
    assertNull(LooksPaid.match(bill(), listOf(txn(5, currency = "USD")), emptySet()))
    assertEquals(emptyList<PaidHint>(), LooksPaid.hints(listOf(bill()), ledger(txn(5, currency = "USD"), txn(6, currency = "AED")), null))
    assertEquals(6L, LooksPaid.hints(listOf(bill()), ledger(txn(5, currency = "USD", at = due), txn(6, at = due + day)), null).single().txnId)
  }

  @Test fun doneAndNotYetTakeOnlyAWaitingBill() {
    assertTrue(LooksPaid.canMarkDone(bill()))
    assertFalse(LooksPaid.canMarkDone(null))
    for (s in listOf(SuggestionState.STARTED, SuggestionState.DONE, SuggestionState.SKIPPED, SuggestionState.EXPIRED)) assertFalse("$s", LooksPaid.canMarkDone(bill(state = s)))
    for (k in listOf(SuggestionKind.REPLY, SuggestionKind.EVENT, SuggestionKind.MONEY)) assertFalse("$k", LooksPaid.canMarkDone(bill(kind = k)))
    assertNull("an id that is not a waiting bill writes nothing", LooksPaid.notYet("1:5", 9, 5, setOf(1L)))
    assertNull(LooksPaid.notYet(null, 9, 5, emptySet()))
  }

  @Test fun theHintCarriesNoTextFromTheMessage() {
    val h = LooksPaid.toMap(LooksPaid.hints(listOf(bill()), ledger(txn(5)), null).single())
    assertEquals(setOf("suggestionId", "txnId", "amountMinor", "currency", "at"), h.keys)
  }

  // Source pin: the module only reads hints and moves a bill on the owner's tap; no code path closes a bill from a match.
  @Test fun onlyTheOwnersTapMovesABill() {
    val module = java.io.File("src/main/java/expo/modules/inflowcore/InflowCoreModule.kt").also { assertTrue(it.absolutePath, it.isFile) }.readText()
    val looks = module.substringAfter("Function(\"looksPaid\")").substringBefore("Function(")
    assertFalse(looks, looks.contains("SuggestionMoves") || looks.contains("setState") || looks.contains("setMeta"))
    val done = module.substringAfter("Function(\"doneSuggestion\")").substringBefore("Function(")
    assertTrue(done, done.contains("val moved = LooksPaid.canMarkDone(suggestions.get(id)) && SuggestionMoves.move(suggestions, id, SuggestionState.DONE, now)"))
    assertTrue("expired bills are swept before the check", done.indexOf("suggestions.expire(now)") in 0 until done.indexOf("canMarkDone"))
    val notYet = module.substringAfter("Function(\"notYetPaid\")").substringBefore("Function(")
    assertTrue(notYet, notYet.contains("LooksPaid.notYet(s.meta(LooksPaid.META), suggestionId, txnId, bills)?.let { s.setMeta(LooksPaid.META, it) }"))
    val users = java.io.File("src/main/java/expo/modules/inflowcore").walk().filter { it.isFile && it.extension == "kt" && it.readText().contains("LooksPaid.") }.map { it.name }.toSet()
    // The other two only read it for Jarvis's list ("may be paid"): neither may close a bill there.
    assertEquals(setOf("InflowCoreModule.kt", "JarvisShares.kt", "AutopilotProvider.kt"), users)
    val jarvis = java.io.File("src/main/java/expo/modules/inflowcore/core/JarvisShares.kt").readText()
    val coming = java.io.File("src/main/java/expo/modules/inflowcore/android/AutopilotProvider.kt").readText().substringAfter("COMING_UP -> MatrixCursor(").substringBefore("else -> throw")
    assertTrue(coming, coming.contains("LooksPaid.META"))
    for (text in listOf(jarvis, coming)) assertFalse(text, text.contains("SuggestionMoves") || text.contains("setState") || text.contains("setMeta"))
    assertFalse(java.io.File("src/main/java/expo/modules/inflowcore/core/LooksPaid.kt").readText().let { it.contains("setState") || it.contains("SuggestionMoves") })
  }
}
