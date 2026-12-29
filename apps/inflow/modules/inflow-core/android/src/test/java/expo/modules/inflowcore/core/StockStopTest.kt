package expo.modules.inflowcore.core

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** "Stop" on a stock sender gives the ledger what the AI read in its messages meanwhile. It comes late, so it only fills what is empty. Names are made up. */
class StockStopTest {
  private val t0 = 1_700_000_000_000L
  private val min = 60_000L
  private val store = MemoryLedgerStore()
  private val ledger = Ledger(store, { null })
  private val sms = "PKR 9000 sent to EXAMPLE SHOP 0091 Raast ID PK***0000 from your BAF A/C *4321 on 15-Nov-23 03:13 Tx ID FT0000000000TEST"
  private val held = AiMoney(Direction.OUT, false, 900_000, "PKR", null, "Example Shop", "Shopping")

  private fun stop(item: Long) = ledger.onAi(item, held, Channel.EMAIL, t0 + 16 * min, late = true)!!

  @Test fun aNameTypedByHandStaysWhicheverMessageTheKeptReadingCameFrom() {
    val bank = ledger.onItem(1, sms, Channel.SMS, t0)!!
    ledger.editLabel(bank, "Uncle's shop")
    store.setCategory(bank, "Family")
    val mine = store.get(bank)!!
    assertEquals("the bank's own message, read again", bank, stop(1))
    assertEquals("another message about it", bank, stop(2))
    assertEquals(mine.copy(channels = setOf(Channel.SMS, Channel.EMAIL)), store.get(bank))
    assertEquals(1, store.txns.size)
  }

  @Test fun whatTheAiSaidSinceStaysTooAndOnlyWhatIsEmptyIsFilled() {
    val bank = ledger.onItem(1, sms, Channel.SMS, t0)!!
    store.setAiDetails(bank, "Groceries", null)
    stop(2)
    assertEquals("Groceries" to "Example Shop", store.get(bank)!!.let { it.category to it.label })
    val other = ledger.onItem(3, sms.replace("9000", "7000").replace("TEST", "MORE"), Channel.SMS, t0)!!
    ledger.onAi(4, held.copy(amountMinor = 700_000), Channel.EMAIL, t0 + min, late = true)
    assertEquals("Shopping" to "Example Shop", store.get(other)!!.let { it.category to it.label })
  }

  @Test fun aPaymentTheOwnerCalledNoOwnTransferStaysSo() {
    val bank = ledger.onItem(1, sms, Channel.SMS, t0)!!
    ledger.setOwnTransfer(bank, false)
    ledger.onAi(2, held.copy(own = true), Channel.EMAIL, t0 + min, late = true)
    assertEquals(false to true, store.get(bank)!!.let { it.own to it.ownSet })
  }

  // Deleted while the email about it was kept aside: the same rule that would have joined the two says it is that payment.
  @Test fun aPaymentTheOwnerDeletedMeanwhileDoesNotComeBack() {
    val bank = ledger.onItem(1, sms, Channel.SMS, t0)!!
    val other = ledger.onItem(3, sms.replace("TEST", "MORE"), Channel.SMS, t0 - 20 * 86_400_000L)!!
    fun kept(item: Long, money: AiMoney, at: Long) = HeldMoney(item, money, Channel.EMAIL, at)
    store.held += listOf(
      kept(2, held, t0 + 16 * min), kept(4, held.copy(amountMinor = 800_000), t0), kept(5, held.copy(direction = Direction.IN), t0), kept(6, held.copy(counterparty = "Somebody Else"), t0 + 17 * min),
    )
    assertTrue(ledger.deleteByOwner(bank))
    assertEquals("only the one about it is forgotten", listOf(4L, 5L, 6L), store.held.map { it.itemId })
    assertEquals(setOf(other), store.txns.keys)
  }

  @Test fun stopComesLateAndTheOwnersOwnTransferSwitchEndsThePutBack() {
    val main = File("src/main/java/expo/modules/inflowcore")
    assertTrue(Regex("""\.unmark\(key\) \{ ledger\.onAi\(it\.itemId, it\.money, it\.channel, it\.at, late = true\) \}""").containsMatchIn(File(main, "InflowCoreModule.kt").readText()))
    val setOwn = File(main, "android/SqlLedgerStore.kt").readText().substringAfter("override fun setOwn(").substringBefore("\n  }\n")
    assertTrue("a payment the owner switched by hand is no longer Stop's to put back", setOwn.contains("run(StockSql.FORGET_MOVED, id)"))
  }
}
