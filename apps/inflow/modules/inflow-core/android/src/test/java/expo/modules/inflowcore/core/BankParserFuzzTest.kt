package expo.modules.inflowcore.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

private val NOV13_120254 = java.time.ZonedDateTime.of(2026, 11, 13, 12, 2, 54, 0, java.time.ZoneId.of("Asia/Karachi")).toInstant().toEpochMilli()

/** Wave 16: BankParser (and Accounts.resolve, AccountLabel) on mutated bank texts and on texts generated from each pattern's grammar. */
class BankParserFuzzTest {
  private val fixtures = listOf(
    "Dear Customer,\nPKR 593,249.01 Credited to your A/C: 0847-1***2310 on 13-Nov-26 at 12:02:54\nBal: Reply with AB\n021111225111",
    "Dear Customer,\nYour Debit Card against A/C: 0847-1***2310 is charged for PKR 1,500.00 on 12-Nov-26 at 16:23:38 at SHAAFI INTERNATIONAL HOSPIslamabad PK.",
    "PKR 50,000 received from HAROON MUKHTAR* in your UBL A/C *1733 on 01-OCT-2026 21:03 via your Raast ID. Tx ID 7224343340. For info 111825888.",
    "Dear Customer,\nPKR 5,000.00 Debited from your A/C: 0847-1***2310 on 2-Nov-26 at 18:45:48 Bal: Reply with AB 021111225111",
    "PKR 2490 has been transferred to Test Shop from your BAFL A/C *2310 on 11-Nov-2026 at 12:30 via QR Tx ID FT26315ABCDEFGH1",
    "PKR 2,490.00 paid to Test Shop from your BAFL A/C *2310 on 11-Nov-2026 12:32 via RAAST Tx FT26315ABCDEFGH1",
    "PKR 1,500.00 sent to Some Person TMB from your BAF A/C **2310 on 3-Nov-26 10:15:22 with Fee PKR 5.00 via FT Tx ID FT26307ZZZZZZZZZ",
    "PKR 300 sent to Some Person PK***1234 from your BAF A/C *2310 on 5-Nov-26 09:10 Tx ID FT26309YYYYYYYYY",
    "PKR 3,897.00 Paid to NTEL Consumer ID 123456 from your BAF A/C **2310 on 4-Nov-26 11:11:11 via UBPS Tx ID FT26308XXXXXXXX1",
    "PKR 1000 received from Some Person MUCBPKKKRTG in your BAF A/C *2310 via your Raast ID on 08-11-26 at 12:00 Tx ID FT26312VVVVVVVVV",
    "Your OTP for transferring PKR 5,000.00 to Some Person from your BAF A/C **2310 is 123456",
    "Dear Customer, PKR 500 has been transferred to your wallet as cashback. Offer valid till 30-Nov-26",
    "OTP 123456 for PKR 25,000 at Daraz",
    "PKR 5 received from   in your UBL A/C *1733 on 01-OCT-2026",
    "PKR 5 received from \t\n in your BAF A/C *2310 Tx ID FT26312VVVVVVVVV",
    "You paid PKR. 5 to   via Raast. Account Details: x - 28*33 Transaction ID: 1",
    Samples.UBL_EMAIL,
    Samples.ALFALAH_EMAIL,
    Samples.ALFALAH_EMAIL.lines().filter { it.isNotBlank() }.joinToString(" "),
  )

  private val account = Regex("(Alfalah|UBL) (\\d{1,4})")

  // What every parse must keep, whatever the text: a real amount, PKR, at most four account digits, a clean id and name.
  private fun invariants(p: Parsed?) {
    if (p == null) return
    assertTrue("amount ${p.amountMinor} is negative", p.amountMinor >= 0)
    assertEquals("PKR", p.currency)
    val m = account.matchEntire(p.account)
    assertTrue("account '${p.account}' is not '<bank> <digits>'", m != null)
    assertEquals("partial means fewer than four digits", m!!.groupValues[2].length < 4, p.accountPartial)
    p.txId?.let { assertTrue("tx id '$it'", it.isNotEmpty() && it.all { c -> c in 'A'..'Z' || c in 'a'..'z' || c in '0'..'9' }) }
    p.counterparty?.let { assertTrue("counterparty '${Fuzz.show(it)}' is blank or untrimmed", it.isNotBlank() && it == it.trim()) }
    // What leaves the phone (the Nexus debits share, the money export) never carries more than four account digits.
    assertTrue(AccountLabel.of(p.account).count(Char::isDigit) <= 4)
    val resolved = Accounts.resolve(p, listOf("Alfalah 2310", "UBL 1733", "UBL 0033", "Alfalah 9310"))
    assertEquals(p.amountMinor, resolved.amountMinor)
    assertTrue(account.matches(resolved.account))
  }

  @Test fun mutatedFixturesNeverBreakTheParse() {
    Fuzz.each("bank mutant", Fuzz.mutants(16_001L, fixtures, 4000)) { text -> invariants(BankParser.parse(text)) }
  }

  // Grammar: each pattern with a random amount, account, name and id must give back exactly what was put in.
  private val names = listOf(
    "Ali Khan", "HAROON MUKHTAR*", "JAYISHA NOOR", "Test Shop", "K-Electric", "Daraz.pk", "علی خان", "محمد عمران", "Café Zürich", "Shop 🛒",
    "Al-Fatah Store", "ABC (Pvt) Ltd", "M/S Rehman & Sons", "x",
  )

  private data class Case(val text: String, val want: Parsed)

  private fun generate(r: FuzzRng): Case {
    val minor = when (r.int(4)) {
      0 -> r.long(100_000) * 100
      1 -> r.long(10_000_000)
      2 -> r.long(1_000_000_000_000L)
      else -> r.long(100) + 1
    }
    val amt = Fuzz.money(r, minor)
    val d4 = "%04d".format(r.int(10_000))
    val name = r.pick(names)
    val tx = "FT" + List(r.range(6, 14)) { "ABCDEFGHJKLMNPQRSTUVWXYZ0123456789"[r.int(34)] }.joinToString("")
    val sp = { if (r.chance(20)) "  " else if (r.chance(10)) "\n" else " " }
    val masked = r.pick(listOf("0847-1***$d4", "*$d4", "**$d4", d4, "xxxx$d4", "1234-5678-$d4"))
    return when (r.int(8)) {
      0 -> Case("Dear Customer,\nPKR${sp()}$amt Credited to your A/C:${sp()}$masked on 13-Nov-26 at 12:02:54", Parsed(Direction.IN, minor, "PKR", "Alfalah $d4", null, null, at = NOV13_120254))
      1 -> Case(
        "Your Debit Card against A/C: $masked is charged for PKR $amt on 12-Nov-26 at 16:23:38 at $name.",
        Parsed(Direction.OUT, minor, "PKR", "Alfalah $d4", name.trimEnd('.'), null),
      )
      2 -> Case(
        "PKR $amt received from $name in your UBL A/C *$d4 on 01-OCT-2026 21:03 via your Raast ID. Tx ID 7224343340.",
        Parsed(Direction.IN, minor, "PKR", "UBL $d4", name, "7224343340"),
      )
      3 -> {
        val shown = r.range(1, 4)
        val tail = d4.takeLast(shown)
        Case(
          "Dear Customer,\n\nYou paid PKR.${if (r.chance(50)) " " else ""}$amt to $name via Raast.\n\nAccount Details: Some Branch, Islamabad - 28*****$tail\nTransaction ID: 1430551744\n",
          Parsed(Direction.OUT, minor, "PKR", "UBL $tail", name, "1430551744", accountPartial = shown < 4),
        )
      }
      4 -> Case(
        "Ref# $tx\nAccount/IBAN\n*****$d4\nTransaction Type\nPOS\nTax/Charges\nPKR 0.0000/-\nAmount\nPKR $amt/-\n",
        Parsed(Direction.OUT, minor, "PKR", "Alfalah $d4", null, tx),
      )
      5 -> Case("PKR $amt Debited from your ${r.pick(listOf("", "BAF ", "BAFL "))}A/C: $masked on 2-Nov-26", Parsed(Direction.OUT, minor, "PKR", "Alfalah $d4", null, null))
      6 -> Case(
        "PKR $amt ${r.pick(listOf("has been transferred", "transferred", "paid", "sent"))} to $name from your BAF A/C *$d4 on 5-Nov-26 Tx ID $tx",
        Parsed(Direction.OUT, minor, "PKR", "Alfalah $d4", name, tx),
      )
      else -> Case(
        "PKR $amt received from $name in your BAFL A/C **$d4 via your Raast ID on 08-11-26 Tx ID $tx",
        Parsed(Direction.IN, minor, "PKR", "Alfalah $d4", name, tx),
      )
    }
  }

  @Test fun generatedBankTextsGiveBackWhatWasPutIn() {
    val r = FuzzRng(16_002L)
    Fuzz.each("bank grammar", List(3000) { generate(r) }, describe = { Fuzz.show(it.text) }) { c ->
      val got = BankParser.parse(c.text)
      invariants(got)
      assertEquals(c.want, got)
    }
  }

  // A code sent before a payment is not the payment: no grammar of a stated code may come out as a transaction.
  @Test fun aStatedCodeBeforeAPaymentIsNeverATransaction() {
    val r = FuzzRng(16_003L)
    val cases = List(2000) {
      val amt = Fuzz.money(r, r.long(10_000_000) + 100)
      val name = r.pick(names)
      val code = "%06d".format(r.int(1_000_000))
      val acct = r.pick(listOf("your BAF A/C **2310", "your A/C: 0847-1***2310", "your UBL A/C *1733", "your BAFL A/C *2310"))
      r.pick(
        listOf(
          "Your OTP for transferring PKR $amt to $name from $acct is $code",
          "Your OTP to send PKR $amt to $name from $acct is $code. Do not share it.",
          "OTP $code: confirm PKR $amt to $name from $acct. Never share it.",
          "Use OTP $code to pay PKR $amt to $name from $acct",
          "$code is your OTP for PKR $amt to $name from $acct",
          "Your one-time password for PKR $amt to be sent to $name from $acct is $code",
          "Verification code $code for PKR $amt transfer to $name in $acct",
        ),
      )
    }
    Fuzz.each("stated code", cases) { text ->
      assertTrue("Ingest reads a code", OtpSweep.isOtp("com.google.android.apps.messaging", text))
      assertNull(BankParser.parse(text))
    }
  }

  // Bank emails are converted from HTML and can be long; a long text, or a pattern's start repeated with no end, stays quick.
  @Test fun longAndRepeatedTextsStayLinearEnough() {
    val r = FuzzRng(16_004L)
    val heads = listOf(
      "You paid PKR. 7,000.00 to ", "You paid PKR. 1 to A via Raast. Account Details: x - 28*33 ", "PKR 1 sent to ", "PKR 1 received from ",
      "Debit Card against A/C: 0847-1***2310 is charged for PKR 1 on 1 at 1:00 at ", "Account/IBAN *2310 Transaction Type POS ",
      "PKR 1 Credited to your A/C 1", "A/C: ", "PKR ", "1,", "*",
    )
    // 10,000 characters: a long bank email after HtmlText. The patterns are quadratic at worst ("PKR 1 received from " repeated: 80 ms).
    val inputs = heads.map { it.repeat(10_000 / it.length) } +
      List(40) { val a = r.pick(heads); val b = r.pick(heads); (a + b).repeat(10_000 / (a + b).length) } +
      fixtures.map { it.repeat(30) }
    Fuzz.each("bank long", inputs, limitMs = 2000) { text -> invariants(BankParser.parse(text)) }
  }
}
