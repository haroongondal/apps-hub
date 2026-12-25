package expo.modules.inflowcore.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class BankParserTest {
  private val credit =
    "Dear Customer,\nPKR 593,249.01 Credited to your A/C: 0847-1***2310 on 13-Nov-26 at 12:02:54\nBal: Reply with AB\n021111225111"
  private val debit =
    "Dear Customer,\nYour Debit Card against A/C: 0847-1***2310 is charged for PKR 1,500.00 on 12-Nov-26 at 16:23:38 at SHAAFI INTERNATIONAL HOSPIslamabad PK."
  private val ubl =
    "PKR 50,000 received from HAROON MUKHTAR* in your UBL A/C *1733 on 01-OCT-2026 21:03 via your Raast ID. Tx ID 7224343340. For info 111825888."

  @Test fun alfalahCredit() {
    val at = java.time.ZonedDateTime.of(2026, 11, 13, 12, 2, 54, 0, java.time.ZoneId.of("Asia/Karachi")).toInstant().toEpochMilli()
    assertEquals(Parsed(Direction.IN, 59324901, "PKR", "Alfalah 2310", null, null, at = at), BankParser.parse(credit))
  }

  @Test fun alfalahDebit() {
    assertEquals(
      Parsed(Direction.OUT, 150000, "PKR", "Alfalah 2310", "SHAAFI INTERNATIONAL HOSPIslamabad PK", null),
      BankParser.parse(debit),
    )
  }

  @Test fun ublRaast() {
    assertEquals(Parsed(Direction.IN, 5000000, "PKR", "UBL 1733", "HAROON MUKHTAR*", "7224343340"), BankParser.parse(ubl))
  }

  @Test fun lineBreaksAndDoubleSpacesParseTheSame() {
    val messy = { s: String -> s.replace(" ", "  ").replace("\n", "\r\n") }
    assertEquals(BankParser.parse(credit), BankParser.parse(messy(credit)))
    assertEquals(BankParser.parse(debit), BankParser.parse(messy(debit)))
    assertEquals(BankParser.parse(ubl), BankParser.parse(messy(ubl)))
    assertEquals(BankParser.parse(ubl), BankParser.parse(ubl.replace(" ", "\n")))
  }

  @Test fun caseDoesNotMatter() {
    assertEquals(BankParser.parse(credit), BankParser.parse(credit.uppercase()))
  }

  @Test fun amountsWithoutCommasOrDecimals() {
    assertEquals(150000L, BankParser.parse(debit.replace("1,500.00", "1500"))?.amountMinor)
    assertEquals(150050L, BankParser.parse(debit.replace("1,500.00", "1,500.5"))?.amountMinor)
  }

  @Test fun notMoneyGivesNull() {
    assertNull(BankParser.parse("Mahana 5GB 12 ghantay main khatam ho jaye gi. Abhi recharge karein."))
    assertNull(BankParser.parse("OTP 123456 for PKR 25,000 at Daraz"))
    assertNull(BankParser.parse("Get PKR 500 cashback on your next order"))
  }

  private val ublEmail = Samples.UBL_EMAIL
  private val alfalahEmail = Samples.ALFALAH_EMAIL

  @Test fun ublRaastOutEmail() {
    assertEquals(
      Parsed(Direction.OUT, 700000, "PKR", "UBL 33", "JAYISHA NOOR", "1430551744", accountPartial = true, at = java.time.ZonedDateTime.of(2026, 10, 23, 18, 53, 20, 0, java.time.ZoneId.of("Asia/Karachi")).toInstant().toEpochMilli()),
      BankParser.parse(ublEmail),
    )
  }

  private val nov12at419pm = java.time.ZonedDateTime.of(2026, 11, 12, 16, 19, 0, 0, java.time.ZoneId.of("Asia/Karachi")).toInstant().toEpochMilli()

  @Test fun alfalahPosEmail() {
    val want = Parsed(Direction.OUT, 170000, "PKR", "Alfalah 2310", null, "FT263160G6MC4S12", at = nov12at419pm)
    assertEquals(want, BankParser.parse(alfalahEmail))
    val joined = alfalahEmail.lines().filter { it.isNotBlank() }.joinToString(" ")
    assertEquals(want, BankParser.parse(joined))
  }

  // Every outgoing type of the template is read (the Ref# is the SMS's Tx ID), with a dashed account number and the printed time.
  @Test fun alfalahTransferAndBillEmails() {
    val transfer = alfalahEmail.replace("POS", "Funds Transfer").replace("*****2310", "****0847-1******2310")
    assertEquals(Parsed(Direction.OUT, 170000, "PKR", "Alfalah 2310", null, "FT263160G6MC4S12", at = nov12at419pm), BankParser.parse(transfer))
    assertEquals("Alfalah 2310", BankParser.parse(alfalahEmail.replace("POS", "Bill Payment"))?.account)
    assertEquals(Direction.OUT, BankParser.parse(alfalahEmail.replace("POS", "IBFT"))?.direction)
    val joined = transfer.lines().filter { it.isNotBlank() }.joinToString(" ")
    assertEquals(BankParser.parse(transfer), BankParser.parse(joined))
  }

  // The plain "Credit" type is money in (seen in the 8 Dec and 30 Nov 2026 emails); other incoming-sounding types stay with the AI.
  @Test fun alfalahCreditEmailIsMoneyIn() {
    val want = Parsed(Direction.IN, 170000, "PKR", "Alfalah 2310", null, "FT263160G6MC4S12", at = nov12at419pm)
    assertEquals(want, BankParser.parse(alfalahEmail.replace("POS", "Credit")))
    assertEquals(want, BankParser.parse(alfalahEmail.replace("POS", "Credit").lines().filter { it.isNotBlank() }.joinToString(" ")))
  }

  @Test fun alfalahEmailOfOtherMoneyInIsLeftToTheAi() {
    assertNull(BankParser.parse(alfalahEmail.replace("POS", "Funds Transfer Credit")))
    assertNull(BankParser.parse(alfalahEmail.replace("POS", "Credit Card Payment")))
    assertNull(BankParser.parse(alfalahEmail.replace("POS", "Inward Raast")))
  }

  @Test fun alfalahCreditSmsTakesItsStatedTime() {
    val at = java.time.ZonedDateTime.of(2026, 11, 30, 10, 29, 27, 0, java.time.ZoneId.of("Asia/Karachi")).toInstant().toEpochMilli()
    val sms = "Dear Customer, PKR 441,170.48 Credited to your A/C: 0847-1***2310 on 30-Nov-26 at 10:29:27 Bal: Reply with AB 021111225111"
    assertEquals(Parsed(Direction.IN, 44117048, "PKR", "Alfalah 2310", null, null, at = at), BankParser.parse(sms))
    assertNull(BankParser.parse("PKR 100 Credited to your A/C: *2310")!!.at)
  }

  @Test fun alfalahEmailWithoutATimeHasNone() {
    assertNull(BankParser.parse(alfalahEmail.replace("Thursday, November 12, 2026 | 4:19 PM", ""))!!.at)
  }

  @Test fun raastIdIsNotPartOfTheName() {
    val a = "PKR 124000 sent to M.NADEEM ASHRAF S/O M.ASHRAF Raast ID PK***0311 from your BAF A/C *2310 on 17-Dec-26 14:54 Tx ID FT2635106Y2VVZ4M"
    assertEquals("M.NADEEM ASHRAF S/O M.ASHRAF", BankParser.parse(a)?.counterparty)
    val b = "PKR 22000 sent to JALAL ELECTRONICS Raast ID PK***: 1006 from your BAF A/C *2310 on 12-Dec-26 16:32 Tx ID FT2634609F0J3JL8"
    assertEquals("JALAL ELECTRONICS", BankParser.parse(b)?.counterparty)
    assertEquals("M.NADEEM ASHRAF S/O M.ASHRAF", BankParser.cleanName("M.NADEEM ASHRAF S/O M.ASHRAF Raast ID"))
    assertEquals("RAAST IDEAS", BankParser.cleanName("RAAST IDEAS"))
  }

  @Test fun taxLineIsNotAmount() {
    assertNull(BankParser.parse(alfalahEmail.replace("Amount\n\nPKR 1,700.00/-\n\n", "")))
  }

  @Test fun hyphenatedBranchNameDoesNotBreakTheAccount() {
    val text = Samples.UBL_EMAIL.replace("Pwd Colony Road Branch, Islamabad", "F-10 Markaz Branch, Islamabad")
    assertEquals("UBL 33", BankParser.parse(text)?.account)
    assertEquals(true, BankParser.parse(text)?.accountPartial)
  }

  // Alfalah SMS formats (stage 4b K1): the real wording with the owner's numbers and names replaced.
  private fun alfalah(direction: Direction, minor: Long, counterparty: String?, txId: String?) =
    Parsed(direction, minor, "PKR", "Alfalah 2310", counterparty, txId)

  @Test fun alfalahDebitedFromYourAccount() {
    assertEquals(
      alfalah(Direction.OUT, 500000, null, null),
      BankParser.parse("Dear Customer,\nPKR 5,000.00 Debited from your A/C: 0847-1***2310 on 2-Nov-26 at 18:45:48 Bal: Reply with AB 021111225111"),
    )
  }

  @Test fun alfalahQrTransfer() {
    assertEquals(
      alfalah(Direction.OUT, 249000, "Test Shop", "FT26315ABCDEFGH1"),
      BankParser.parse("PKR 2490 has been transferred to Test Shop from your BAFL A/C *2310 on 11-Nov-2026 at 12:30 via QR Tx ID FT26315ABCDEFGH1"),
    )
  }

  @Test fun alfalahRaastPaid() {
    assertEquals(
      alfalah(Direction.OUT, 249000, "Test Shop", "FT26315ABCDEFGH1"),
      BankParser.parse("PKR 2,490.00 paid to Test Shop from your BAFL A/C *2310 on 11-Nov-2026 12:32 via RAAST Tx FT26315ABCDEFGH1"),
    )
  }

  @Test fun alfalahSentWithFeeKeepsTheBankTagAndSkipsTheFee() {
    assertEquals(
      alfalah(Direction.OUT, 150000, "Some Person TMB", "FT26307ZZZZZZZZZ"),
      BankParser.parse("PKR 1,500.00 sent to Some Person TMB from your BAF A/C **2310 on 3-Nov-26 10:15:22 with Fee PKR 5.00 via FT Tx ID FT26307ZZZZZZZZZ"),
    )
  }

  @Test fun alfalahSentDropsTheMaskedIban() {
    assertEquals(
      alfalah(Direction.OUT, 30000, "Some Person", "FT26309YYYYYYYYY"),
      BankParser.parse("PKR 300 sent to Some Person PK***1234 from your BAF A/C *2310 on 5-Nov-26 09:10 Tx ID FT26309YYYYYYYYY"),
    )
  }

  @Test fun alfalahBillPaymentDropsTheConsumerId() {
    assertEquals(
      alfalah(Direction.OUT, 389700, "NTEL", "FT26308XXXXXXXX1"),
      BankParser.parse("PKR 3,897.00 Paid to NTEL Consumer ID 123456 from your BAF A/C **2310 on 4-Nov-26 11:11:11 via UBPS Tx ID FT26308XXXXXXXX1"),
    )
  }

  @Test fun alfalahReceivedFromAccount() {
    assertEquals(
      alfalah(Direction.IN, 5000000, "Some Person BAF", "FT26310WWWWWWWWW"),
      BankParser.parse("PKR 50,000.00 received from Some Person BAF in your BAF A/C **2310 on 6-Nov-26 14:00:00 via FT Tx ID FT26310WWWWWWWWW"),
    )
  }

  @Test fun alfalahReceivedViaRaastId() {
    assertEquals(
      alfalah(Direction.IN, 100000, "Some Person MUCBPKKKRTG", "FT26312VVVVVVVVV"),
      BankParser.parse("PKR 1000 received from Some Person MUCBPKKKRTG in your BAF A/C *2310 via your Raast ID on 08-11-26 at 12:00 Tx ID FT26312VVVVVVVVV"),
    )
  }

  private val sent = "PKR 300 sent to Some Person from your BAF A/C *2310 on 5-Nov-26 09:10 "

  // "Txn ID FT..." is not the plan's "Tx ID": the money still parses, the id is null (never "n").
  @Test fun txnIdWordingGivesNoIdRatherThanTheLetterN() {
    val p = BankParser.parse(sent + "Txn ID FT26315ABCDEFGH1")!!
    assertEquals(30000, p.amountMinor)
    assertNull(p.txId)
  }

  @Test fun txnWithoutAnIdReturnsNull() {
    assertNull(BankParser.parse(sent + "via Tx ID")!!.txId)
    assertNull(BankParser.parse(sent + "via Txn")!!.txId)
  }

  @Test fun alfalahOtpTextIsNotMoney() {
    assertNull(BankParser.parse("Your OTP for transferring PKR 5,000.00 to Some Person from your BAF A/C **2310 is 123456"))
  }

  @Test fun alfalahOffersAreNotMoney() {
    assertNull(BankParser.parse("Dear Customer, PKR 500 has been transferred to your wallet as cashback. Offer valid till 30-Nov-26"))
  }

  // Wave 16 fuzz: a long email repeating a pattern's start with no end ("You paid … via Raast … Account Details: … - 28*33" with no
  // "Transaction ID", or POS blocks with no Amount) made the nested lazy gaps backtrack for minutes and stalled the Gmail sync.
  @Test fun aRepeatedStartWithNoEndStaysQuick() {
    val texts = listOf(
      "You paid PKR. 1 to A via Raast. Account Details: x - 28*33 ".repeat(60),
      "Account/IBAN *2310 Transaction Type POS Amount ".repeat(300),
    )
    Fuzz.each("repeated start", texts, limitMs = 500) { assertNull(BankParser.parse(it)) }
    // The whole pattern still reads, also after a part that has no end.
    assertEquals(BankParser.parse(ublEmail), BankParser.parse("Account Details: x - 28*44 Transaction Type POS\n" + ublEmail + ublEmail))
    assertEquals(BankParser.parse(alfalahEmail), BankParser.parse(alfalahEmail.replace("Amount\n\nPKR 1,700.00/-", "Amount\n\nPKR 1,700.00/-\nTransaction Type\nPOS")))
  }

  // Wave 16 fuzz: the UBL patterns kept a name of only spaces as the counterparty " ".
  @Test fun aUblNameOfOnlySpacesIsNoName() {
    assertNull(BankParser.parse("PKR 5 received from   in your UBL A/C *1733 on 01-OCT-2026")!!.counterparty)
    assertNull(BankParser.parse("You paid PKR. 5 to   via Raast. Account Details: x - 28*33 Transaction ID: 1")!!.counterparty)
    assertEquals("HAROON MUKHTAR*", BankParser.parse("PKR 5 received from  HAROON  MUKHTAR*  in your UBL A/C *1733")!!.counterparty)
  }
}
