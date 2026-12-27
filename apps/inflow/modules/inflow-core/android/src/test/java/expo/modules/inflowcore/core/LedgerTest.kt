package expo.modules.inflowcore.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class LedgerTest {
  private val min = 60_000L
  private val t0 = 1_700_000_000_000L
  private val store = MemoryLedgerStore()
  private var owner: String? = null
  private val ledger = Ledger(store, { owner })
  private var nextItem = 1L

  private fun debit(amount: String = "1,500.00", account: String = "0847-1***2310") =
    "Dear Customer,\nYour Debit Card against A/C: $account is charged for PKR $amount on 12-Nov-26 at 16:23:38 at SHAAFI INTERNATIONAL HOSPIslamabad PK."
  private fun credit(amount: String, account: String = "0847-1***2310") =
    "Dear Customer,\nPKR $amount Credited to your A/C: $account on 13-Nov-26 at 12:02:54\nBal: Reply with AB"
  private fun ubl(amount: String = "50,000", txId: String = "7224343340") =
    "PKR $amount received from HAROON MUKHTAR* in your UBL A/C *1733 on 01-OCT-2026 21:03 via your Raast ID. Tx ID $txId. For info 111825888."

  private fun item(text: String, channel: Channel, at: Long) = ledger.onItem(nextItem++, text, channel, at)

  @Test fun smsAndNotificationMerge() {
    val a = item(debit(), Channel.SMS_NOTIFICATION, t0)
    val b = item(debit(), Channel.SMS, t0 + 2 * min)
    assertNotNull(a)
    assertEquals(a, b)
    assertEquals(1, store.txns.size)
    assertEquals(setOf(Channel.SMS, Channel.SMS_NOTIFICATION), store.txns.values.single().channels)
  }

  @Test fun mergedTxnKeepsEarliestSourceTime() {
    item(debit(), Channel.SMS, t0 + 2 * min)
    item(debit(), Channel.SMS_NOTIFICATION, t0)
    assertEquals(t0, store.txns.values.single().at)
  }

  @Test fun sameChannelNeverMerges() {
    val a = item(debit(), Channel.SMS, t0)
    val b = item(debit(), Channel.SMS, t0 + min)
    assertNotEquals(a, b)
    assertEquals(2, store.txns.size)
  }

  @Test fun outsideWindowNoMerge() {
    item(debit(), Channel.SMS_NOTIFICATION, t0)
    item(debit(), Channel.SMS, t0 + 11 * min)
    assertEquals(2, store.txns.size)
  }

  @Test fun differentAccountNoMerge() {
    item(debit(), Channel.SMS_NOTIFICATION, t0)
    item(debit(account = "0847-1***9999"), Channel.SMS, t0 + min)
    assertEquals(2, store.txns.size)
  }

  @Test fun txIdMergesAcrossDays() {
    val a = item(ubl(), Channel.SMS_NOTIFICATION, t0)
    val b = item(ubl(), Channel.SMS, t0 + 3 * 86_400_000L)
    assertEquals(a, b)
    assertEquals(1, store.txns.size)
  }

  @Test fun differentTxIdsNeverMerge() {
    item(ubl(txId = "111"), Channel.SMS_NOTIFICATION, t0)
    item(ubl(txId = "222"), Channel.SMS, t0 + min)
    assertEquals(2, store.txns.size)
  }

  @Test fun sourceWithoutTxIdAdoptsIt() {
    val cut = ubl().substringBefore(" Tx ID")
    val a = item(cut, Channel.SMS_NOTIFICATION, t0)
    assertNull(store.get(a!!)!!.txId)
    assertEquals(a, item(ubl(), Channel.SMS, t0 + min))
    assertEquals("7224343340", store.get(a)!!.txId)
  }

  @Test fun ownByName() {
    owner = "Haroon Mukhtar"
    val id = item(ubl(), Channel.SMS, t0)!!
    assertTrue(store.get(id)!!.own)
    assertFalse(store.get(id)!!.ownSet)
  }

  @Test fun notOwnWithoutName() {
    val id = item(ubl(), Channel.SMS, t0)!!
    assertFalse(store.get(id)!!.own)
  }

  @Test fun nameMatchingIgnoresPunctuationCaseAndSpaces() {
    assertTrue(OwnTransfer.nameMatches("HAROON MUKHTAR*", "Haroon  Mukhtar"))
    assertFalse(OwnTransfer.nameMatches("HAROON MUKHTAR", "Haroon Ali"))
    assertFalse(OwnTransfer.nameMatches(null, "Haroon"))
    assertFalse(OwnTransfer.nameMatches("*", ""))
  }

  @Test fun pairsOwnTransfer() {
    val out = item(debit("50,000.00"), Channel.SMS, t0)!!
    val inn = item(ubl("50,000", "1"), Channel.SMS, t0 + 20 * min)!!
    for (id in listOf(out, inn)) {
      assertTrue(store.get(id)!!.own)
      assertEquals(minOf(out, inn), store.get(id)!!.pairId)
      assertFalse(store.get(id)!!.ownSet)
    }
  }

  @Test fun noPairBeyondThirtyMinutes() {
    val out = item(debit("50,000.00"), Channel.SMS, t0)!!
    val inn = item(ubl("50,000", "1"), Channel.SMS, t0 + 31 * min)!!
    assertFalse(store.get(out)!!.own)
    assertFalse(store.get(inn)!!.own)
    assertNull(store.get(inn)!!.pairId)
  }

  @Test fun noPairWithinOneAccount() {
    val out = item(debit("50,000.00"), Channel.SMS, t0)!!
    val inn = item(credit("50,000.00"), Channel.SMS, t0 + 5 * min)!!
    assertFalse(store.get(out)!!.own)
    assertFalse(store.get(inn)!!.own)
  }

  @Test fun ownerOverrideWins() {
    val out = item(debit("50,000.00"), Channel.SMS, t0)!!
    val inn = item(ubl("50,000", "1"), Channel.SMS, t0 + 20 * min)!!
    ledger.setOwnTransfer(inn, false)
    for (id in listOf(out, inn)) {
      val t = store.get(id)!!
      assertFalse(t.own)
      assertTrue(t.ownSet)
      assertNull(t.pairId)
    }
    // A later matching transaction must not take either side back.
    val again = item(credit("50,000.00", "0000-0***4444"), Channel.SMS, t0 + 25 * min)!!
    assertFalse(store.get(again)!!.own)
    assertFalse(store.get(out)!!.own)
  }

  @Test fun ownerOverrideFromTheLowerIdSideAlsoUnlinksPartner() {
    val out = item(debit("50,000.00"), Channel.SMS, t0)!!
    val inn = item(ubl("50,000", "1"), Channel.SMS, t0 + min)!!
    ledger.setOwnTransfer(minOf(out, inn), false)
    assertFalse(store.get(maxOf(out, inn))!!.own)
  }

  @Test fun ownerCanMarkOwn() {
    val id = item(ubl(), Channel.SMS, t0)!!
    ledger.setOwnTransfer(id, true)
    assertTrue(store.get(id)!!.own)
    assertTrue(store.get(id)!!.ownSet)
  }

  @Test fun sameItemOnce() {
    assertNotNull(ledger.onItem(7, debit(), Channel.SMS, t0))
    assertNull(ledger.onItem(7, debit(), Channel.SMS, t0))
    assertEquals(1, store.txns.size)
  }

  @Test fun nonTransactionTextIsIgnored() {
    assertNull(item("OTP 123456 for PKR 25,000 at Daraz", Channel.SMS, t0))
    assertTrue(store.txns.isEmpty())
  }

  @Test fun ownerNameChangedReevaluatesPastTransactions() {
    val id = item(ubl(), Channel.SMS, t0)!!
    assertFalse(store.get(id)!!.own)
    owner = "Haroon Mukhtar"
    ledger.ownerNameChanged(null)
    assertTrue(store.get(id)!!.own)
    assertFalse(store.get(id)!!.ownSet)
    owner = null
    ledger.ownerNameChanged("Haroon Mukhtar")
    assertFalse(store.get(id)!!.own)
  }

  @Test fun ownerNameChangeLeavesPairedAndHandSetAlone() {
    owner = "Haroon Mukhtar"
    val chosen = item(ubl(txId = "1"), Channel.SMS, t0)!!
    ledger.setOwnTransfer(chosen, false)
    val out = item(debit("50,000"), Channel.SMS, t0 + 40 * min)!!
    val into = item(credit("50,000", "9999"), Channel.SMS, t0 + 41 * min)!!
    val pairId = store.get(out)!!.pairId
    assertNotNull(pairId)
    owner = "Someone Else"
    ledger.ownerNameChanged("Haroon Mukhtar")
    assertFalse(store.get(chosen)!!.own)
    assertTrue(store.get(chosen)!!.ownSet)
    assertTrue(store.get(out)!!.own)
    assertTrue(store.get(into)!!.own)
    assertEquals(pairId, store.get(into)!!.pairId)
  }

  private fun alfalahPos(amount: String = "1,700.00") = Samples.ALFALAH_EMAIL.replace("1,700.00", amount)

  @Test fun emailMergesWithSmsByWindow() {
    val sms = item(debit("1,700.00"), Channel.SMS, t0)!!
    val email = item(alfalahPos(), Channel.EMAIL, t0 + 4 * min)
    assertEquals(sms, email)
    val t = store.txns.values.single()
    assertEquals(setOf(Channel.SMS, Channel.EMAIL), t.channels)
    assertEquals("FT263160G6MC4S12", t.txId)
  }

  @Test fun emailFillsMissingCounterparty() {
    val id = item(alfalahPos(), Channel.EMAIL, t0)!!
    assertNull(store.get(id)!!.counterparty)
    assertEquals(id, item(debit("1,700.00"), Channel.SMS, t0 + min))
    assertEquals("SHAAFI INTERNATIONAL HOSPIslamabad PK", store.get(id)!!.counterparty)
  }

  @Test fun mergeKeepsAnExistingCounterparty() {
    val id = item(debit("1,700.00"), Channel.SMS, t0)!!
    item(alfalahPos(), Channel.EMAIL, t0 + min)
    assertEquals("SHAAFI INTERNATIONAL HOSPIslamabad PK", store.get(id)!!.counterparty)
  }

  @Test fun ublEmailResolvesToKnownAccount() {
    item(ubl(), Channel.SMS, t0)
    val id = item(Samples.UBL_EMAIL, Channel.EMAIL, t0 + min)!!
    assertEquals("UBL 1733", store.get(id)!!.account)
  }

  @Test fun ublEmailWithNoKnownAccountKeepsPartial() {
    val id = item(Samples.UBL_EMAIL, Channel.EMAIL, t0)!!
    assertEquals("UBL 33", store.get(id)!!.account)
  }

  // --- AI money (R28)
  private fun aiMoney(
    amount: Long = 150_000, direction: Direction = Direction.OUT, own: Boolean = false, account: String? = "Alfalah 2310",
    counterparty: String? = "Dr Khan", category: String = "Health",
  ) = AiMoney(direction, own, amount, "PKR", account, counterparty, category)

  private fun ai(money: AiMoney, channel: Channel, at: Long) = ledger.onAi(nextItem++, money, channel, at)

  @Test fun aiOnPatternTxnSetsCategoryOnly() {
    val id = item(debit("1,500.00"), Channel.SMS, t0)!!
    val source = nextItem - 1
    assertEquals(id, ledger.onAi(source, aiMoney(amount = 999_900, direction = Direction.IN, account = "UBL 1733", category = "Health"), Channel.SMS, t0))
    val t = store.get(id)!!
    assertEquals(150_000L, t.amountMinor)
    assertEquals(Direction.OUT, t.direction)
    assertEquals("Alfalah 2310", t.account)
    assertEquals("Health", t.category)
    assertEquals("Dr Khan", t.label)
    assertEquals("SHAAFI INTERNATIONAL HOSPIslamabad PK", t.counterparty)
    assertFalse(t.byAi)
    assertEquals(1, store.txns.size)
  }

  @Test fun aiOnlyTxnCountsAndIsMarked() {
    val id = ai(aiMoney(amount = 50_000, counterparty = "Daraz", category = "Shopping"), Channel.NOTIFICATION, t0)!!
    val t = store.get(id)!!
    assertTrue(t.byAi)
    assertFalse(t.own)
    assertEquals(50_000L, t.amountMinor)
    assertEquals("Shopping", t.category)
    assertEquals("Daraz", t.label)
    assertEquals("Daraz", t.counterparty)
    assertEquals("Other account", t.account)
    assertEquals(setOf(Channel.NOTIFICATION), t.channels)
    assertEquals(id, store.txnOfItem(nextItem - 1))
  }

  @Test fun aiAccountMatchesAKnownAccountIgnoringCaseElseIsOtherAccount() {
    item(debit(), Channel.SMS, t0)
    val known = ai(aiMoney(amount = 700, account = "alfalah 2310"), Channel.NOTIFICATION, t0 + 20 * min)!!
    assertEquals("Alfalah 2310", store.get(known)!!.account)
    val unknown = ai(aiMoney(amount = 800, account = "Invented Bank 0000"), Channel.NOTIFICATION, t0 + 20 * min)!!
    assertEquals("Other account", store.get(unknown)!!.account)
    val none = ai(aiMoney(amount = 900, account = null), Channel.NOTIFICATION, t0 + 20 * min)!!
    assertEquals("Other account", store.get(none)!!.account)
  }

  @Test fun aiOnlyMergesWithSmsByDedup() {
    val sms = item(debit("1,500.00"), Channel.SMS, t0)!!
    val merged = ai(aiMoney(amount = 150_000, account = "Alfalah 2310", counterparty = "Shaafi Hospital", category = "Health"), Channel.NOTIFICATION, t0 + 4 * min)
    assertEquals(sms, merged)
    assertEquals(1, store.txns.size)
    val t = store.get(sms)!!
    assertEquals(setOf(Channel.SMS, Channel.NOTIFICATION), t.channels)
    assertEquals("Health", t.category)
    assertEquals("Shaafi Hospital", t.label)
    assertFalse(t.byAi)
    assertEquals("SHAAFI INTERNATIONAL HOSPIslamabad PK", t.counterparty)
  }

  @Test fun aiOnlyDoesNotMergeOnTheSameChannelOrAnotherKnownAccount() {
    item(ubl(), Channel.SMS, t0 - 3 * 86_400_000L)   // makes "UBL 1733" a known account
    item(debit("1,500.00"), Channel.SMS, t0)
    ai(aiMoney(account = "Alfalah 2310"), Channel.SMS, t0 + min)
    ai(aiMoney(account = "UBL 1733"), Channel.NOTIFICATION, t0 + min)
    assertEquals(4, store.txns.size)
  }

  // The duplicates on the owner's phone: the AI's reading of a bank message hours after the bank's own text, with an account it did not know.
  @Test fun aiReadingOfAPaymentHoursLaterFoldsIntoTheBankText() {
    val sms = item(debit("1,500.00"), Channel.SMS, t0)!!
    assertEquals(sms, ai(aiMoney(account = null, counterparty = "Others"), Channel.NOTIFICATION, t0 + 5 * 60 * min))
    assertEquals(1, store.txns.size)
    assertEquals("SHAAFI INTERNATIONAL HOSPIslamabad PK", store.get(sms)!!.counterparty)
    assertFalse(store.get(sms)!!.byAi)
  }

  @Test fun aiReadingTwoDaysAwayOrOfAnotherAiTxnStaysApart() {
    item(debit("1,500.00"), Channel.SMS, t0)
    ai(aiMoney(account = null), Channel.NOTIFICATION, t0 + 49 * 60 * min)
    val first = ai(aiMoney(amount = 22_200, account = null, counterparty = "Jazz"), Channel.SMS, t0)!!
    assertNotEquals(first, ai(aiMoney(amount = 22_200, account = null, counterparty = "Jazz"), Channel.NOTIFICATION, t0 + 60 * min))
    assertEquals(4, store.txns.size)
  }

  // The AI read the bank's email first, the bank's SMS came 16 minutes later, and the payment showed twice.
  private val raastSms = "PKR 12000 sent to SAMPLE PERSON Raast ID PK***0000 from your BAF A/C *2310 on 15-Nov-23 03:13 Tx ID FT0000000000TEST"
  private fun raastAi(account: String? = "Alfalah 2310", name: String = "Sample Person") = aiMoney(amount = 1_200_000, account = account, counterparty = name, category = "Family")

  @Test fun anAiReadingBeforeTheBankTextFoldsIntoIt() {
    item(debit("999.00"), Channel.SMS, t0 - 180 * min)   // makes "Alfalah 2310" a known account
    for (account in listOf("Alfalah 2310", null)) {
      val aiTxn = ai(raastAi(account), Channel.EMAIL, t0)!!
      val sms = item(raastSms, Channel.SMS, t0 + 16 * min)!!
      assertNull(store.get(aiTxn))
      val t = store.get(sms)!!
      assertEquals(2, store.txns.size)
      assertEquals(setOf(Channel.SMS, Channel.EMAIL), t.channels)
      assertEquals("SAMPLE PERSON", t.counterparty)
      assertEquals("Alfalah 2310", t.account)
      assertEquals("Family", t.category)
      assertFalse(t.byAi)
      store.deleteTxn(sms)
    }
  }

  @Test fun anAiRowThatFoldsKeepsTheOwnersCategoryAndReceipt() {
    item(debit("999.00"), Channel.SMS, t0 - 180 * min)
    val aiTxn = ai(raastAi(), Channel.EMAIL, t0)!!
    store.setCategory(aiTxn, "Rent")
    store.putReceiptLink(ReceiptLink(aiTxn, "bbbbbbbbbbbbbbbb", 2))
    val sms = item(raastSms, Channel.SMS, t0 + 16 * min)!!
    assertNull(store.get(aiTxn))
    assertEquals("Rent", store.get(sms)!!.category)
    assertTrue(store.get(sms)!!.categorySet)
    assertEquals(ReceiptLink(sms, "bbbbbbbbbbbbbbbb", 2), store.receiptLink(sms))
  }

  @Test fun anEarlierAiReadingOfAnotherPaymentStaysApart() {
    item(debit("999.00"), Channel.SMS, t0 - 180 * min)
    val otherName = ai(raastAi(null, "Other Traders"), Channel.EMAIL, t0)!!
    val tooEarly = ai(raastAi(), Channel.EMAIL, t0 - 170 * min)!!
    val decided = ai(raastAi(), Channel.NOTIFICATION, t0 - 60 * min)!!
    store.setOwn(decided, false, true, null)
    item(raastSms, Channel.SMS, t0 + 16 * min)
    assertTrue(store.txns.keys.containsAll(setOf(otherName, tooEarly, decided)))
    assertEquals(5, store.txns.size)
  }

  // With an unknown account, a different payee is a different payment on every path: a wrong join would lose a real one.
  @Test fun aDifferentPayeeOnAnUnknownAccountIsNeverJoined() {
    item(raastSms, Channel.SMS, t0)
    ai(raastAi(null, "Other Traders"), Channel.NOTIFICATION, t0 + 60 * min)
    val old = store.add(Parsed(Direction.OUT, 1_200_000, "PKR", OTHER_ACCOUNT, "Third Shop", null), t0 + 30 * min, own = false, byAi = true)
    store.addSource(old, nextItem++, Channel.EMAIL, null, t0 + 30 * min)
    assertEquals(0, ledger.repairDuplicates())
    assertEquals(3, store.txns.size)
  }

  @Test fun anAiOwnMarkIsNotCopiedOntoTheBanksRow() {
    item(debit("999.00"), Channel.SMS, t0 - 180 * min)
    ai(aiMoney(amount = 1_200_000, own = true, counterparty = "Sample Person"), Channel.EMAIL, t0)
    val sms = item(raastSms, Channel.SMS, t0 + 16 * min)!!
    assertEquals(2, store.txns.size)
    assertFalse(store.get(sms)!!.own)
  }

  @Test fun repairFoldsAnAiRowMadeBeforeTheBankText() {
    val sms = item(raastSms, Channel.SMS, t0 + 16 * min)!!
    val old = store.add(Parsed(Direction.OUT, 1_200_000, "PKR", "Alfalah 2310", "Sample Person", null), t0, own = false, byAi = true)
    store.addSource(old, nextItem++, Channel.EMAIL, null, t0)
    assertEquals(1, ledger.repairDuplicates())
    assertEquals(setOf(sms), store.txns.keys)
  }

  // UBL mails one payment twice, and the AI reads the second mail; two real payments of one amount keep their two rows.
  @Test fun aSecondEmailOfOnePaymentFoldsButTwoPaymentsStay() {
    fun bank(ref: String, at: Long) = store.add(Parsed(Direction.OUT, 900_000, "PKR", "UBL 1733", "Haroon Mukhtar", ref), at, own = true)
      .also { store.addSource(it, nextItem++, Channel.EMAIL, ref, at) }
    val a = bank("1", t0)
    val b = bank("2", t0 + min)
    val copy = store.add(Parsed(Direction.OUT, 900_000, "PKR", "UBL 1733", "Alfalah", null), t0 + 2 * min, own = true, byAi = true)
    store.addSource(copy, nextItem++, Channel.EMAIL, null, t0 + 2 * min)
    assertEquals(1, ledger.repairDuplicates())
    assertEquals(setOf(a, b), store.txns.keys)
    assertEquals(b, ai(aiMoney(amount = 900_000, account = "UBL 1733", own = true), Channel.EMAIL, t0 + 3 * min))
    ai(aiMoney(amount = 900_000, account = "UBL 1733", own = true), Channel.EMAIL, t0 + 60 * min)
    assertEquals(3, store.txns.size)
  }

  private fun alfalahSms(amount: String, ref: String) =
    "PKR $amount Paid to SNGPL Consumer ID 47991625238 from your BAF A/C **2310 on 17-Dec-26 14:52:48 via UBPS Tx ID $ref"

  private val nov12at419pm = java.time.ZonedDateTime.of(2026, 11, 12, 16, 19, 0, 0, java.time.ZoneId.of("Asia/Karachi")).toInstant().toEpochMilli()

  @Test fun aLateTransferEmailFoldsIntoItsSmsByTheReference() {
    val sms = item(alfalahSms("1,700.00", "FT263160G6MC4S12"), Channel.SMS, nov12at419pm)!!
    val email = alfalahPos().replace("POS", "Bill Payment")
    assertEquals(sms, item(email, Channel.EMAIL, nov12at419pm + 3 * 60 * min))
    assertEquals(sms, item(email, Channel.EMAIL_NOTIFICATION, nov12at419pm + 4 * 86_400_000L))
    assertEquals(1, store.txns.size)
    assertEquals(nov12at419pm, store.get(sms)!!.at)
  }

  @Test fun aCardEmailSyncedDaysLaterFoldsIntoTheCardSmsByThePrintedTime() {
    val sms = item(debit("1,700.00"), Channel.SMS, nov12at419pm + 20_000)!!
    assertEquals(sms, item(alfalahPos(), Channel.EMAIL, nov12at419pm + 3 * 86_400_000L))
    assertEquals(setOf(Channel.SMS, Channel.EMAIL), store.get(sms)!!.channels)
  }

  // A "Credited to your A/C" SMS delivered half an hour late and its Credit email synced days later are one payment, by the times both state.
  @Test fun aLateCreditSmsAndItsCreditEmailAreOnePayment() {
    val sms = item("Dear Customer, PKR 1,700.00 Credited to your A/C: 0847-1***2310 on 12-Nov-26 at 16:19:05", Channel.SMS, nov12at419pm + 30 * min)!!
    assertEquals(sms, item(alfalahPos().replace("POS", "Credit"), Channel.EMAIL, nov12at419pm + 3 * 86_400_000L))
    assertEquals(setOf(Channel.SMS, Channel.EMAIL), store.get(sms)!!.channels)
    assertEquals(Direction.IN, store.get(sms)!!.direction)
  }

  @Test fun anEmailOnItsOwnTakesThePrintedTime() {
    val id = item(alfalahPos(), Channel.EMAIL, nov12at419pm + 3 * 86_400_000L)!!
    assertEquals(nov12at419pm, store.get(id)!!.at)
  }

  @Test fun repairFoldsOldAiAndEmailCopiesIntoTheBankText() {
    val sms = item(debit("1,500.00"), Channel.SMS, t0)!!
    val aiCopy = store.add(Parsed(Direction.OUT, 150_000, "PKR", OTHER_ACCOUNT, "Others", null), t0 + 3 * 60 * min, own = false, byAi = true)
    store.addSource(aiCopy, nextItem++, Channel.EMAIL_NOTIFICATION, null, t0 + 3 * 60 * min)
    store.setAiDetails(aiCopy, "Health", "Shaafi")
    val emailCopy = store.add(Parsed(Direction.OUT, 150_000, "PKR", "Alfalah 2310", null, "FT1"), t0 + 2 * 86_400_000L, own = false)
    store.addSource(emailCopy, nextItem++, Channel.EMAIL, "FT1", t0 + 2 * 86_400_000L)
    val decided = store.add(Parsed(Direction.OUT, 150_000, "PKR", OTHER_ACCOUNT, null, null), t0 + 60 * min, own = false, byAi = true)
    store.addSource(decided, nextItem++, Channel.NOTIFICATION, null, t0 + 60 * min)
    store.setOwn(decided, false, true, null)
    val elsewhere = store.add(Parsed(Direction.OUT, 150_000, "PKR", OTHER_ACCOUNT, null, null), t0 + 3 * 86_400_000L, own = false, byAi = true)
    store.addSource(elsewhere, nextItem++, Channel.NOTIFICATION, null, t0 + 3 * 86_400_000L)

    assertEquals(2, ledger.repairDuplicates())
    assertEquals(setOf(sms, decided, elsewhere), store.txns.keys)
    val t = store.get(sms)!!
    assertEquals(setOf(Channel.SMS, Channel.EMAIL, Channel.EMAIL_NOTIFICATION), t.channels)
    assertEquals("FT1", t.txId)
    assertEquals("Health", t.category)
    assertEquals(t0, t.at)
    assertEquals(sms, store.txnOfItem(nextItem - 4))
    assertEquals(0, ledger.repairDuplicates())
  }

  // UBL mails one Raast transfer twice: at once with a time and an ID, and hours later with the day only.
  private fun ublFirst(id: String, time: String = "08:25:06 AM") =
    "Dear SAMPLE OWNER ,\n\nYou paid PKR. 9,000.00 to SAMPLE PERSON via Raast.\n\nHere are the details:\n\nAccount Title: SAMPLE OWNER\n" +
      "Account Details: Sample Branch - 28*****33\nDate: 12-Nov-2026\nTime: $time\nTransaction ID: $id\n"
  private fun ublSecond(day: String = "Thursday   November  12, 2026", what: String = "RAAST P2P FT TO SAMPLE PERSON MCB ACCT: PK00MUCB*********000 MSGID: X") =
    "Dear  SAMPLE OWNER ,\n\nA Transfer Debit transaction of PKR. 9,000.00 was made in your Account No:  28*****33 (SAMPLE OWNER)  in SAMPLE ROAD on $day.\n\n" +
      "Transaction description: $what\n\nInstrument number: 1\n\nRegards,\nUBL Digital"
  private val nov12at825am = java.time.ZonedDateTime.of(2026, 11, 12, 8, 25, 6, 0, java.time.ZoneId.of("Asia/Karachi")).toInstant().toEpochMilli()

  @Test fun ublsSecondMailHoursLaterJoinsItsTransferInEitherOrder() {
    val sent = nov12at825am + 31 * min to nov12at825am + 260 * min
    for (secondFirst in listOf(false, true)) {
      val texts = listOf(ublFirst("111") to sent.first, ublSecond() to sent.second).let { if (secondFirst) it.reversed() else it }
      val ids = texts.map { (text, at) -> item(text, Channel.EMAIL, at) }
      assertEquals(ids[0], ids[1])
      val t = store.txns.values.single()
      assertEquals("111", t.txId)
      assertEquals(nov12at825am, t.at)
      assertEquals("SAMPLE PERSON", t.counterparty)
      store.deleteTxn(t.id)
    }
  }

  @Test fun twoUblTransfersOfOneAmountKeepTwoRowsAndTheirSecondMailsSplit() {
    val a = item(ublFirst("111"), Channel.EMAIL, nov12at825am + min)!!
    val b = item(ublFirst("222", "08:26:10 AM"), Channel.EMAIL, nov12at825am + 2 * min)!!
    assertNotEquals(a, b)
    assertEquals(setOf(a, b), setOf(item(ublSecond(), Channel.EMAIL, nov12at825am + 260 * min), item(ublSecond(), Channel.EMAIL, nov12at825am + 261 * min)))
    assertEquals(2, store.txns.size)
  }

  @Test fun ublsSecondMailOfAnotherDayStaysApartAndOtherTypesStayWithTheAi() {
    item(ublFirst("111"), Channel.EMAIL, nov12at825am + min)
    item(ublSecond("Friday   November  13, 2026"), Channel.EMAIL, nov12at825am + 30 * 60 * min)
    assertEquals(2, store.txns.size)
    assertNull(BankParser.parse(ublSecond(what = "EB1 UBL DIGITAL:1BILL PAYMENT 1")))
  }

  @Test(timeout = 5_000) fun aHostileUblMailFullOfSpacesOrRepeatsIsReadQuickly() {
    val gap = " ".repeat(50_000)
    assertNull(BankParser.parse(ublSecond(what = "RAAST P2P FT TO$gap")))
    assertNull(BankParser.parse(ublSecond(what = "RAAST P2P FT TO A$gap")))
    assertNull(BankParser.parse(ublSecond(what = "RAAST P2P FT TO " + "A ".repeat(25_000))))
    assertNull(BankParser.parse(ublSecond(day = "x").repeat(200)))
    assertNull(BankParser.parse(ublSecond(what = "none").repeat(200)))
    assertNull(BankParser.parse(ublFirst("1").substringBefore("Time:") + gap)?.at)
  }

  @Test fun anAiRowOfUblsSecondMailIsReplacedAndJoinsTheTransfer() {
    val bank = item(ublFirst("111"), Channel.EMAIL, nov12at825am + min)!!
    val mail = nextItem++
    val old = ledger.onAi(mail, aiMoney(amount = 900_000, account = "UBL 33", counterparty = "Alfalah"), Channel.EMAIL, nov12at825am + 260 * min)!!
    assertNotEquals(bank, old)
    assertEquals(bank, ledger.onItem(mail, ublSecond(), Channel.EMAIL, nov12at825am + 260 * min))
    assertEquals(setOf(bank), store.txns.keys)
  }

  @Test fun repairDropsAPlaceholderCleanName() {
    val id = item(debit("1,500.00"), Channel.SMS, t0)!!
    store.setAiDetails(id, "Health", "Others")
    ledger.repairDuplicates()
    assertNull(store.get(id)!!.label)
    assertEquals("Health", store.get(id)!!.category)
  }

  @Test fun repairCleansANameSavedWithRaastId() {
    val id = store.add(Parsed(Direction.OUT, 100, "PKR", "Alfalah 2310", "KAMRAN ULLAH Raast ID", "FT9"), t0, own = false)
    store.addSource(id, nextItem++, Channel.SMS, "FT9", t0)
    ledger.repairDuplicates()
    assertEquals("KAMRAN ULLAH", store.get(id)!!.counterparty)
  }

  @Test fun aiOwnFlagNeverOverridesOwner() {
    val id = item(ubl(), Channel.SMS, t0)!!
    val source = nextItem - 1
    ledger.setOwnTransfer(id, false)
    ledger.onAi(source, aiMoney(amount = 5_000_000, direction = Direction.IN, own = true, account = "UBL 1733"), Channel.SMS, t0)
    val t = store.get(id)!!
    assertFalse(t.own)
    assertTrue(t.ownSet)
  }

  @Test fun aiOwnTransferMarksOwn() {
    val id = ai(aiMoney(amount = 50_000, own = true, account = null, counterparty = null, category = "Other"), Channel.NOTIFICATION, t0)!!
    assertTrue(store.get(id)!!.own)
    assertFalse(store.get(id)!!.ownSet)
    val pattern = item(ubl(txId = "55"), Channel.SMS, t0 + 40 * min)!!
    ledger.onAi(nextItem - 1, aiMoney(amount = 5_000_000, direction = Direction.IN, own = true, account = "UBL 1733"), Channel.SMS, t0)
    assertTrue(store.get(pattern)!!.own)
    assertFalse(store.get(pattern)!!.ownSet)
  }

  @Test fun aiNeverTakesOwnAwayFromAPatternTxn() {
    owner = "Haroon Mukhtar"
    val id = item(ubl(), Channel.SMS, t0)!!
    ledger.onAi(nextItem - 1, aiMoney(amount = 5_000_000, direction = Direction.IN, own = false, account = "UBL 1733"), Channel.SMS, t0)
    assertTrue(store.get(id)!!.own)
  }

  @Test fun aiOnlyTxnNeverPairsWithAnOppositeTxn() {
    val out = item(debit("50,000.00"), Channel.SMS, t0)!!
    val inn = ai(aiMoney(amount = 5_000_000, direction = Direction.IN, account = "Invented 1", counterparty = "Someone", category = "Other"), Channel.NOTIFICATION, t0 + 10 * min)!!
    assertFalse(store.get(out)!!.own)
    assertFalse(store.get(inn)!!.own)
    assertNull(store.get(inn)!!.pairId)
  }

  @Test fun aiForTheSameItemTwiceStaysOneTxn() {
    val source = nextItem++
    val a = ledger.onAi(source, aiMoney(amount = 700), Channel.NOTIFICATION, t0)
    val b = ledger.onAi(source, aiMoney(amount = 700, category = "Food"), Channel.NOTIFICATION, t0)
    assertEquals(a, b)
    assertEquals(1, store.txns.size)
    assertEquals("Food", store.get(a!!)!!.category)
  }

  @Test fun ownerCategoryIsNeverOverwrittenByAi() {
    val id = ai(aiMoney(amount = 700, category = "Other"), Channel.NOTIFICATION, t0)!!
    store.setCategory(id, "Rent")
    assertTrue(store.get(id)!!.categorySet)
    store.setAiDetails(id, "Food & dining", "KFC")
    assertEquals("Rent", store.get(id)!!.category)
    assertEquals("KFC", store.get(id)!!.label)
    // The item AI run reaching the same txn again also leaves the owner's choice alone.
    ledger.onAi(nextItem - 1, aiMoney(amount = 700, category = "Groceries"), Channel.NOTIFICATION, t0)
    assertEquals("Rent", store.get(id)!!.category)
  }

  @Test fun ownerCategoryOfAReplacedAiTxnSurvivesDedupOntoACategorisedTxn() {
    item(debit("999.00"), Channel.SMS, t0 - 180 * min)   // makes "Alfalah 2310" a known account
    val aiTxn = ai(aiMoney(amount = 150_000, account = "Alfalah 2310", category = "Other"), Channel.NOTIFICATION, t0)!!
    val source = nextItem - 1
    store.setCategory(aiTxn, "Rent")
    val pattern = item(debit("1,500.00"), Channel.SMS, t0 + 2941 * min)!!   // 49 hours later: its own txn
    store.setAiDetails(pattern, "Health", null)
    assertEquals(pattern, ledger.onItem(source, debit("1,500.00"), Channel.NOTIFICATION, t0 + 2942 * min))
    assertNull(store.get(aiTxn))
    assertEquals("Rent", store.get(pattern)!!.category)
    assertTrue(store.get(pattern)!!.categorySet)
  }

  @Test fun clearingOwnerCategoryLetsAiFillItAgain() {
    val id = ai(aiMoney(amount = 700, category = "Other"), Channel.NOTIFICATION, t0)!!
    store.setCategory(id, "Rent")
    store.setCategory(id, null)
    assertFalse(store.get(id)!!.categorySet)
    assertNull(store.get(id)!!.category)
    store.setAiDetails(id, "Food & dining", null)
    assertEquals("Food & dining", store.get(id)!!.category)
  }

  @Test fun aiOwnerNameStillMarksAnAiOnlyTxnOwn() {
    owner = "Haroon Mukhtar"
    val id = ai(aiMoney(amount = 700, counterparty = "HAROON MUKHTAR"), Channel.NOTIFICATION, t0)!!
    assertTrue(store.get(id)!!.own)
    assertFalse(store.get(id)!!.ownSet)
  }

  @Test fun ownerNameChangeKeepsAnAiOwnMarkWithAnUnrelatedCounterparty() {
    val id = ai(aiMoney(amount = 50_000, own = true, counterparty = "Ali Traders", category = "Other"), Channel.NOTIFICATION, t0)!!
    assertTrue(store.get(id)!!.own)
    owner = "Haroon Mukhtar"
    ledger.ownerNameChanged(null)
    assertTrue(store.get(id)!!.own)
    owner = null
    ledger.ownerNameChanged("Haroon Mukhtar")
    assertTrue(store.get(id)!!.own)
  }

  @Test fun aiOnlyTxnOnAGmailNotificationYieldsToTheEmailsPattern() {
    val notification = nextItem++
    val aiTxn = ledger.onAi(notification, aiMoney(amount = 170_000, account = null, counterparty = "Shaafi", category = "Health"), Channel.EMAIL_NOTIFICATION, t0 + 2 * min)!!
    assertEquals("Other account", store.get(aiTxn)!!.account)
    val pattern = ledger.onItem(notification, alfalahPos(), Channel.EMAIL, t0 + 4 * min)!!
    assertNull(store.get(aiTxn))
    assertEquals(1, store.txns.size)
    assertEquals(pattern, store.txnOfItem(notification))
    assertFalse(store.get(pattern)!!.byAi)
    assertEquals("Alfalah 2310", store.get(pattern)!!.account)
    assertEquals("Health", store.get(pattern)!!.category)
  }

  @Test fun aiTxnWithAnotherSourceOrAnOwnerDecisionIsNotDeletedByAPatternItem() {
    val notification = nextItem++
    val aiTxn = ledger.onAi(notification, aiMoney(amount = 170_000, account = null), Channel.EMAIL_NOTIFICATION, t0)!!
    store.setOwn(aiTxn, false, true, null)
    assertNull(ledger.onItem(notification, alfalahPos(), Channel.EMAIL, t0 + min))
    assertNotNull(store.get(aiTxn))
  }

  @Test fun aiTxnWithTwoSourcesIsNotDeletedByAPatternItemOnOneOfThem() {
    val a = nextItem++
    val b = nextItem++
    val aiTxn = ledger.onAi(a, aiMoney(amount = 170_000, account = null), Channel.NOTIFICATION, t0)!!
    assertEquals(aiTxn, ledger.onAi(b, aiMoney(amount = 170_000, account = null), Channel.EMAIL_NOTIFICATION, t0 + min))
    assertEquals(2, store.sourceCount(aiTxn))
    assertNull(ledger.onItem(a, alfalahPos(), Channel.EMAIL, t0 + 2 * min))
    assertNotNull(store.get(aiTxn))
    assertEquals(2, store.sourceCount(aiTxn))
  }

  @Test fun aReplacedAiTxnPassesItsCategoryAndOwnMarkToThePatternTxn() {
    val notification = nextItem++
    val aiTxn = ledger.onAi(notification, aiMoney(amount = 170_000, account = null, own = true, category = "Food"), Channel.EMAIL_NOTIFICATION, t0)!!
    assertTrue(store.get(aiTxn)!!.own)
    val id = ledger.onItem(notification, alfalahPos(), Channel.EMAIL, t0 + min)!!
    assertNull(store.get(aiTxn))
    assertEquals("Food", store.get(id)!!.category)
    assertTrue(store.get(id)!!.own)
    assertFalse(store.get(id)!!.ownSet)
  }

  // I12: a Nexus receipt linked to the AI-only payment moves to the bank's payment that replaces it.
  @Test fun aReplacedAiTxnPassesItsReceiptLinkToThePatternTxn() {
    val notification = nextItem++
    val aiTxn = ledger.onAi(notification, aiMoney(amount = 170_000, account = null, category = "Food"), Channel.EMAIL_NOTIFICATION, t0)!!
    store.putReceiptLink(ReceiptLink(aiTxn, "0lq3x9k2a7b4c8d1", 5))
    val id = ledger.onItem(notification, alfalahPos(), Channel.EMAIL, t0 + min)!!
    assertNull(store.get(aiTxn))
    assertNull(store.receiptLink(aiTxn))
    assertEquals(ReceiptLink(id, "0lq3x9k2a7b4c8d1", 5), store.receiptLink(id))
  }

  @Test fun aCarriedReceiptLinkNeverOverwritesTheLinkOfThePaymentItMergesInto() {
    item(debit("999.00"), Channel.SMS, t0 - 180 * min)   // makes "Alfalah 2310" a known account
    val aiTxn = ai(aiMoney(amount = 150_000, account = "Alfalah 2310", category = "Other"), Channel.NOTIFICATION, t0)!!
    val source = nextItem - 1
    store.putReceiptLink(ReceiptLink(aiTxn, "bbbbbbbbbbbbbbbb", 2))
    val pattern = item(debit("1,500.00"), Channel.SMS, t0 + 2941 * min)!!   // 49 hours later: its own txn
    store.putReceiptLink(ReceiptLink(pattern, "aaaaaaaaaaaaaaaa", 1))
    assertEquals(pattern, ledger.onItem(source, debit("1,500.00"), Channel.NOTIFICATION, t0 + 2942 * min))
    assertNull(store.receiptLink(aiTxn))
    assertEquals(ReceiptLink(pattern, "aaaaaaaaaaaaaaaa", 1), store.receiptLink(pattern))
  }

  @Test fun aCarriedReceiptLinkMovesOntoThePaymentItMergesIntoWhenThatHasNone() {
    item(debit("999.00"), Channel.SMS, t0 - 180 * min)
    val aiTxn = ai(aiMoney(amount = 150_000, account = "Alfalah 2310", category = "Other"), Channel.NOTIFICATION, t0)!!
    val source = nextItem - 1
    store.putReceiptLink(ReceiptLink(aiTxn, "bbbbbbbbbbbbbbbb", 2))
    val pattern = item(debit("1,500.00"), Channel.SMS, t0 + 2941 * min)!!
    assertEquals(pattern, ledger.onItem(source, debit("1,500.00"), Channel.NOTIFICATION, t0 + 2942 * min))
    assertEquals(ReceiptLink(pattern, "bbbbbbbbbbbbbbbb", 2), store.receiptLink(pattern))
  }

  @Test fun aCarriedReceiptLinkNeverLandsOnAnOwnTransfer() {
    val notification = nextItem++
    val aiTxn = ledger.onAi(notification, aiMoney(amount = 170_000, account = null, own = true, category = "Food"), Channel.EMAIL_NOTIFICATION, t0)!!
    store.putReceiptLink(ReceiptLink(aiTxn, "cccccccccccccccc", 3))
    val id = ledger.onItem(notification, alfalahPos(), Channel.EMAIL, t0 + min)!!
    assertTrue(store.get(id)!!.own)
    assertNull(store.receiptLink(id))
    assertNull(store.receiptLink(aiTxn))
  }

  @Test fun aiOnlyTxnIsNeverPairedByALaterPatternTxn() {
    val inn = ai(aiMoney(amount = 5_000_000, direction = Direction.IN, account = null, counterparty = "Someone", category = "Other"), Channel.NOTIFICATION, t0)!!
    val out = item(debit("50,000.00"), Channel.SMS, t0 + 10 * min)!!
    assertNull(store.get(inn)!!.pairId)
    assertNull(store.get(out)!!.pairId)
    assertFalse(store.get(inn)!!.own)
    assertFalse(store.get(out)!!.own)
  }

  @Test fun aPatternSourceMergingIntoAnAiTxnConfirmsIt() {
    item(debit("999.00"), Channel.SMS, t0 - 180 * min)   // makes "Alfalah 2310" a known account
    val aiTxn = ai(aiMoney(amount = 150_000, account = "Alfalah 2310"), Channel.NOTIFICATION, t0)!!
    assertTrue(store.get(aiTxn)!!.byAi)
    assertEquals(aiTxn, item(debit("1,500.00"), Channel.SMS, t0 + min))
    assertFalse(store.get(aiTxn)!!.byAi)
  }

  // --- Alfalah formats (stage 4b K1)
  private val qr = "PKR 2490 has been transferred to Test Shop from your BAFL A/C *2310 on 11-Nov-2026 at 12:30 via QR Tx ID FT26315ABCDEFGH1"
  private val raast = "PKR 2,490.00 paid to Test Shop from your BAFL A/C *2310 on 11-Nov-2026 12:32 via RAAST Tx FT26315ABCDEFGH1"
  private fun debited(amount: String = "5,000.00") =
    "Dear Customer,\nPKR $amount Debited from your A/C: 0847-1***2310 on 2-Nov-26 at 18:45:48 Bal: Reply with AB 021111225111"

  @Test fun qrAndRaastOfOnePaymentAreOneTxn() {
    val a = item(qr, Channel.SMS, t0)
    val b = item(raast, Channel.SMS, t0 + 2 * min)
    assertEquals(a, b)
    assertEquals(1, store.txns.size)
    // Two real payments of the same amount with different Tx IDs stay two.
    item(qr.replace("FT26315ABCDEFGH1", "FT26315ZZZZZZZZ2"), Channel.SMS, t0 + 3 * min)
    assertEquals(2, store.txns.size)
  }

  @Test fun sentToOwnNayaPayIsOwn() {
    owner = "Haroon Mukhtar"
    val id = item("PKR 1,000.00 sent to Haroon Mukhtar NayaPay from your BAF A/C *2310 on 3-Nov-26 10:15:22 via FT Tx ID FT26307AAAAAAAAA", Channel.SMS, t0)!!
    assertTrue(store.get(id)!!.own)
  }

  @Test fun receivedFromOwnUblBicIsOwn() {
    owner = "Haroon Mukhtar"
    val id = item("PKR 1000 received from Haroon Mukhtar UNILPKKARTG in your BAF A/C *2310 via your Raast ID on 08-11-26 at 12:00 Tx ID FT26312BBBBBBBBB", Channel.SMS, t0)!!
    assertTrue(store.get(id)!!.own)
  }

  @Test fun sameNameWithSurnameIsNotOwn() {
    owner = "Haroon Mukhtar"
    val id = item("PKR 1,000.00 sent to Haroon Mukhtar Khan from your BAF A/C *2310 on 3-Nov-26 10:15:22 via FT Tx ID FT26307CCCCCCCCC", Channel.SMS, t0)!!
    assertFalse(store.get(id)!!.own)
  }

  @Test fun fourDebitsSecondsApartStayFour() {
    repeat(4) { item(debited(), Channel.SMS, t0 + it * 20_000L) }
    assertEquals(4, store.txns.size)
  }

  // Alfalah sends two SMS for one transfer, seconds apart: "Debited from your A/C" (no name) and "sent to <name> ... Tx ID".
  private val sentTo = "PKR 5,000.00 sent to Some Person BAF from your BAF A/C **2310 on 2-Nov-26 18:46:10 Tx ID FT26307AAAAAAAAA"

  @Test fun debitedAndSentToOfOneTransferAreOneTxn() {
    val a = item(debited(), Channel.SMS_NOTIFICATION, t0)!!
    ledger.addChannel(a, Channel.SMS)   // the inbox copy of the same text joins the first item
    val b = item(sentTo, Channel.SMS_NOTIFICATION, t0 + 22_000L)
    assertEquals(a, b)
    assertEquals(1, store.txns.size)
    val t = store.txns.values.single()
    assertEquals("Some Person BAF", t.counterparty)
    assertEquals("FT26307AAAAAAAAA", t.txId)
  }

  @Test fun sentToThenDebitedIsOneTxnToo() {
    val a = item(sentTo, Channel.SMS, t0)
    assertEquals(a, item(debited(), Channel.SMS, t0 + 22_000L))
    assertEquals(1, store.txns.size)
  }

  @Test fun mergingTheNameCanMakeItAnOwnTransfer() {
    owner = "Some Person"
    item(debited(), Channel.SMS, t0)
    item(sentTo, Channel.SMS, t0 + 22_000L)
    assertTrue(store.txns.values.single().own)
  }

  @Test fun twoNamedTransfersOfTheSameAmountStayTwo() {
    item(sentTo, Channel.SMS, t0)
    item(sentTo.replace("Some Person", "Other Person").replace("FT26307AAAAAAAAA", "FT26307BBBBBBBBB"), Channel.SMS, t0 + 30_000L)
    assertEquals(2, store.txns.size)
  }

  @Test fun aSecondDebitAfterACompletedPairStaysSeparate() {
    item(debited(), Channel.SMS, t0)
    item(sentTo, Channel.SMS, t0 + 22_000L)
    item(debited(), Channel.SMS, t0 + 60_000L)
    assertEquals(2, store.txns.size)
  }

  @Test fun aNamedTransferMuchLaterThanADebitStaysSeparate() {
    item(debited(), Channel.SMS, t0)
    item(sentTo, Channel.SMS, t0 + 5 * min)
    assertEquals(2, store.txns.size)
  }

  @Test fun moneyOutSumsEveryFormat() {
    val texts = listOf(
      debited(), qr, raast,
      "PKR 1,500.00 sent to Some Person TMB from your BAF A/C **2310 on 3-Nov-26 10:15:22 with Fee PKR 5.00 via FT Tx ID FT26307ZZZZZZZZZ",
      "PKR 300 sent to Some Person PK***1234 from your BAF A/C *2310 on 5-Nov-26 09:10 Tx ID FT26309YYYYYYYYY",
      "PKR 3,897.00 Paid to NTEL Consumer ID 123456 from your BAF A/C **2310 on 4-Nov-26 11:11:11 via UBPS Tx ID FT26308XXXXXXXX1",
    )
    texts.forEachIndexed { i, text -> item(text, Channel.SMS, t0 + i * 60 * min) }
    assertEquals(500000L + 249000 + 150000 + 30000 + 389700, store.txns.values.filter { it.direction == Direction.OUT }.sumOf { it.amountMinor })
  }

  // The owner's edits and deletes of a transaction.

  @Test fun theOwnerSetsAndClearsTheCleanName() {
    val id = item(debit(), Channel.SMS, t0)!!
    assertTrue(ledger.editLabel(id, "Shaafi Hospital"))
    assertEquals("Shaafi Hospital", store.get(id)!!.label)
    assertTrue(ledger.editLabel(id, null))   // unlike the AI, an edit can clear it
    assertNull(store.get(id)!!.label)
    assertFalse(ledger.editLabel(999, null))
  }

  @Test fun deletingATransactionRemovesItAndBlocksItsSourceItems() {
    val first = nextItem
    val id = item(debit(), Channel.SMS_NOTIFICATION, t0)!!
    item(debit(), Channel.SMS, t0 + min)   // merges: a second source
    assertEquals(2, store.sourceCount(id))
    assertTrue(ledger.deleteByOwner(id))
    assertTrue(store.txns.isEmpty())
    assertTrue(store.sourceBlocked(first) && store.sourceBlocked(first + 1))
    // A blocked item is never read into a transaction again (the backfill or a late AI result).
    assertNull(ledger.onItem(first, debit(), Channel.SMS, t0))
    assertNull(ledger.onAi(first, aiMoney(amount = 150_000), Channel.SMS, t0))
    assertTrue(store.txns.isEmpty())
    assertFalse(ledger.deleteByOwner(id))
  }

  @Test fun deletingOneSideOfAnOwnTransferKeepsTheOtherAnUnpairedOwnTransfer() {
    val out = item(debit("50,000.00"), Channel.SMS, t0)!!
    val inn = item(ubl("50,000", "1"), Channel.SMS, t0 + 20 * min)!!
    assertTrue(store.get(out)!!.own && store.get(inn)!!.own)
    assertEquals(minOf(out, inn), store.get(inn)!!.pairId)
    assertTrue(ledger.deleteByOwner(out))
    val left = store.get(inn)!!
    assertTrue(left.own)
    assertTrue(left.ownSet)   // a name change can no longer flip it
    assertNull(left.pairId)
    assertNull(store.get(out))
  }

  // Raast gives both legs of one transfer the same transaction ID: the money in must not fold into the money out it answers.
  @Test fun aTxIdMatchNeedsTheSameDirectionAndAmount() {
    owner = "Haroon Mukhtar"
    val out = Samples.UBL_EMAIL.replace("7,000.00", "50,000.00").replace("1430551744", "7224343340").replace("28*****33", "28*****45")
    val paid = item(out, Channel.EMAIL, t0)!!
    val received = item(ubl(), Channel.SMS, t0 + min)!!
    assertNotEquals(paid, received)
    assertEquals(2, store.txns.size)
    assertEquals(Direction.OUT, store.get(paid)!!.direction)
    assertEquals(Direction.IN, store.get(received)!!.direction)
    assertTrue(store.get(paid)!!.own && store.get(received)!!.own)
    // The money in's own notification still merges with it.
    assertEquals(received, item(ubl(), Channel.SMS_NOTIFICATION, t0 + 2 * min))
    assertEquals(2, store.txns.size)
  }

  // Wave 7 review: the ID lookup took only the first leg (the money out), so a copy of the money in that came days later made a third transaction.
  @Test fun aLateCopyOfTheIncomingLegJoinsItByTxId() {
    owner = "Haroon Mukhtar"
    val out = Samples.UBL_EMAIL.replace("7,000.00", "50,000.00").replace("1430551744", "7224343340").replace("28*****33", "28*****45")
    val paid = item(out, Channel.EMAIL, t0)!!
    val received = item(ubl(), Channel.SMS, t0 + min)!!
    assertEquals(received, item(ubl(), Channel.SMS_NOTIFICATION, t0 + 3 * 86_400_000L))
    assertEquals(2, store.txns.size)
    assertEquals(paid, store.byTxId("7224343340", Direction.OUT)!!.id)
    assertEquals(received, store.byTxId("7224343340", Direction.IN)!!.id)
  }
}
