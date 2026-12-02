package expo.modules.inflowcore.core

import java.time.Instant
import java.time.ZoneId
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ReportFiguresTest {
  private val karachi = ZoneId.of("Asia/Karachi")
  private fun at(local: String) = Instant.parse("${local}Z").toEpochMilli() - 5 * 3_600_000L
  private var id = 1L

  private fun txn(
    dir: Direction, minor: Long, local: String, name: String? = null, category: String? = null, account: String = "Alfalah 2310",
    currency: String = "PKR", own: Boolean = false, pairId: Long? = null, label: String? = null,
  ) = Txn(id++, dir, minor, currency, account, name, null, at(local), own, false, pairId, setOf(Channel.SMS), category = category, label = label)

  private fun build(txns: List<Txn>, previous: String? = null) = ReportFigures.build(txns, previous, karachi)

  @Test fun totalsLeaveOwnTransfersOutAndShowThemAsMoves() {
    val f = build(
      listOf(
        txn(Direction.OUT, 100_000, "2025-11-10T10:00:00", "KFC", "Food & dining"),
        txn(Direction.IN, 500_000, "2025-11-10T11:00:00", "Employer", "Salary"),
        txn(Direction.OUT, 300_000, "2025-11-11T10:00:00", "Haroon", own = true, pairId = 9),
        txn(Direction.IN, 300_000, "2025-11-11T10:05:00", "Haroon", own = true, pairId = 9, account = "Meezan 4411"),
        txn(Direction.OUT, 20_000, "2025-11-12T10:00:00", own = true),   // own, other side not seen
        txn(Direction.IN, 7_000, "2025-11-13T10:00:00", own = true, account = "JazzCash"),
      ),
    ).single()
    assertEquals(Flow(500_000, 100_000, 2), f.totals)
    assertEquals(307_000L, f.ownIn)
    assertEquals(320_000L, f.ownOut)
    assertEquals(
      listOf(
        OwnMove("Alfalah 2310", "Meezan 4411", 300_000, "2025-11-11"),
        OwnMove("Alfalah 2310", ReportFigures.ANOTHER_ACCOUNT, 20_000, "2025-11-12"),
        OwnMove(ReportFigures.ANOTHER_ACCOUNT, "JazzCash", 7_000, "2025-11-13"),
      ),
      f.transfers,
    )
    assertEquals(listOf("Alfalah 2310"), f.accounts.map { it.name })   // own-only accounts are not an account row
  }

  @Test fun categoriesSharesAndChangeAgainstThePreviousReport() {
    val txns = listOf(
      txn(Direction.OUT, 300_000, "2025-11-10T10:00:00", "KFC", "Food & dining"),
      txn(Direction.OUT, 100_000, "2025-11-10T12:00:00", "Shell", "Fuel"),
      txn(Direction.OUT, 100_000, "2025-11-11T12:00:00", "Unsorted shop"),   // no category: in the totals, not in a category
      txn(Direction.IN, 900_000, "2025-11-11T09:00:00", "Employer", "Salary"),
    )
    val previous = ReportJson.compose(build(listOf(txn(Direction.OUT, 200_000, "2025-11-03T10:00:00", "KFC", "Food & dining"))), listOf("x"))
    val f = build(txns, previous).single()
    assertEquals(listOf("Food & dining", "Fuel", "Salary"), f.categories.map { it.name })
    val food = f.categories[0]
    assertEquals(60.0, food.share, 0.0)   // 3,000 of 5,000 out
    assertEquals(50.0, food.change!!, 0.0)   // 2,000 -> 3,000
    assertNull(f.categories[1].change)   // no fuel last time
    assertEquals(100.0, f.categories[2].share, 0.0)
    assertEquals("in", f.categories[2].direction)
    assertEquals(ReportFigures.NOT_SORTED, f.largest.first { it.name == "Unsorted shop" }.category)
  }

  @Test fun anUnreadablePreviousReportGivesNoChange() {
    val f = build(listOf(txn(Direction.OUT, 1, "2025-11-10T10:00:00", "KFC", "Food & dining")), "not json").single()
    assertNull(f.categories.single().change)
  }

  @Test fun peopleAndShopsGroupIgnoringCaseUnderTheNewestSpellingAndTheCleanName() {
    val f = build(
      listOf(
        txn(Direction.OUT, 100, "2025-11-10T10:00:00", "kfc gulberg"),
        txn(Direction.OUT, 200, "2025-11-11T10:00:00", "KFC GULBERG"),
        txn(Direction.OUT, 50, "2025-11-11T11:00:00", "IBFT 0000123", label = "علی بھائی"),
        txn(Direction.OUT, 70, "2025-11-12T11:00:00"),
      ),
    ).single()
    assertEquals(listOf(NamedFlow("KFC GULBERG", Flow(0, 300, 2)), NamedFlow(ReportFigures.UNKNOWN, Flow(0, 70, 1)), NamedFlow("علی بھائی", Flow(0, 50, 1))), f.parties)
  }

  @Test fun dailyLargestFeesAndCashUseLocalDates() {
    val f = build(
      listOf(
        txn(Direction.OUT, 500, "2025-11-10T23:30:00", "A", "Food & dining"),
        txn(Direction.OUT, 700, "2025-11-10T00:10:00", "B", "Fees & charges"),
        txn(Direction.OUT, 9_000, "2025-11-12T10:00:00", "ATM", "Cash withdrawal"),
        txn(Direction.OUT, 300, "2025-11-12T11:00:00", "C", "Fees & charges"),
        txn(Direction.OUT, 100, "2025-11-13T11:00:00", "D"),
        txn(Direction.OUT, 200, "2025-11-14T11:00:00", "E"),
        txn(Direction.OUT, 50, "2025-11-15T11:00:00", "F"),
      ),
    ).single()
    assertEquals(listOf("2025-11-10" to 1_200L, "2025-11-12" to 9_300L, "2025-11-13" to 100L, "2025-11-14" to 200L, "2025-11-15" to 50L), f.daily)
    assertEquals(listOf("ATM", "B", "A", "C", "E"), f.largest.map { it.name })
    assertEquals(1_000L to 2L, f.fees)
    assertEquals(9_000L to 1L, f.cash)
  }

  @Test fun currenciesAreNeverAddedTogetherAndTheBiggestOutComesFirst() {
    val f = build(listOf(txn(Direction.OUT, 100, "2025-11-10T10:00:00", "A"), txn(Direction.OUT, 5_000, "2025-11-10T10:00:00", "B", currency = "USD")))
    assertEquals(listOf("USD", "PKR"), f.map { it.currency })
    assertEquals(listOf(5_000L, 100L), f.map { it.totals.out })
  }

  @Test fun theStoredJsonHasTheOldReportsKeys() {
    val json = ReportFigures.json(build(listOf(txn(Direction.OUT, 150_050, "2025-11-10T10:00:00", "KFC", "Food & dining"))), mainUnits = false).toString()
    for (k in listOf("\"totals\"", "\"own\"", "\"transfers\"", "\"categories\"", "\"parties\"", "\"accounts\"", "\"daily\"", "\"largest\"", "\"fees\"", "\"cash\"", "\"share\"", "\"change\"")) {
      assertTrue(k, json.contains(k))
    }
    assertTrue(json.contains("\"out\":150050"))
  }
}
