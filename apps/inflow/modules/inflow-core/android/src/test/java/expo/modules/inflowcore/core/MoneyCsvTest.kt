package expo.modules.inflowcore.core

import java.time.Instant
import java.time.ZoneId
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class MoneyCsvTest {
  private val karachi = ZoneId.of("Asia/Karachi")
  private fun at(local: String) = Instant.parse("${local}Z").toEpochMilli() - 5 * 3_600_000L
  private var id = 1L

  private fun txn(
    minor: Long = 805_050, name: String? = "K-Electric", label: String? = null, account: String = "Alfalah 0123456789012310", category: String? = "Bills & utilities",
    dir: Direction = Direction.OUT, own: Boolean = false, channels: Set<Channel> = setOf(Channel.SMS), byAi: Boolean = false, local: String = "2026-11-12T23:30:00",
  ) = Txn(id++, dir, minor, "PKR", account, name, "TX123", at(local), own, false, null, channels, category = category, label = label, byAi = byAi)

  private fun rows(vararg t: Txn) = MoneyCsv.build(t.toList(), karachi).removePrefix(MoneyCsv.BOM).split("\r\n").dropLast(1)

  @Test fun startsWithABomAndTheHeaderAndEndsEveryLineWithCrlf() {
    val csv = MoneyCsv.build(listOf(txn()), karachi)
    assertTrue(csv.startsWith("﻿date,direction,amount,currency,counterparty,account,category,source,own transfer\r\n"))
    assertTrue(csv.endsWith("\r\n"))
    assertEquals("2026-11-12,out,8050.50,PKR,K-Electric,Alfalah ****2310,Bills & utilities,SMS,no", rows(txn())[1])
  }

  @Test fun theOwnersSavedNameWinsAndUrduIsKeptAsIs() {
    val r = rows(txn(name = "IBFT 0300", label = "علی بھائی‌جان", dir = Direction.IN, minor = 100, category = null))[1]
    assertEquals("2026-11-12,in,1.00,PKR,علی بھائی‌جان,Alfalah ****2310,,SMS,no", r)
  }

  @Test fun rfc4180QuotingForCommasQuotesAndNewlines() {
    val r = rows(txn(label = "Shop, \"Best\"\nBranch"))[1]
    assertTrue(r, r.contains(",\"Shop, \"\"Best\"\"\nBranch\","))
  }

  @Test fun aFormulaLikeNameStaysText() {
    assertTrue(rows(txn(label = "=HYPERLINK(\"x\")"))[1].contains(",\"'=HYPERLINK(\"\"x\"\")\","))
    assertTrue(rows(txn(label = "+92 300"))[1].contains(",'+92 300,"))
    assertTrue(rows(txn(label = "@home"))[1].contains(",'@home,"))
  }

  @Test fun accountsKeepAtMostTheLastFourDigits() {
    val r = rows(txn(account = "Card 4111-1111-1111-1234"), txn(account = "PK36SCBL0000001123456702"), txn(account = "JazzCash"))
    assertTrue(r[1].contains(",Card ****1234,"))
    assertTrue(r[2], r[2].contains(",PK SCBL ****6702,"))
    assertFalse(r.joinToString().contains("41111111") || r.joinToString().contains("0000001123456702"))
    assertTrue(r[3].contains(",JazzCash,"))
  }

  @Test fun sourceAndOwnTransfer() {
    assertEquals("AI", MoneyCsv.source(txn(byAi = true)))
    assertEquals("Gmail and SMS", MoneyCsv.source(txn(channels = setOf(Channel.SMS_NOTIFICATION, Channel.EMAIL))))
    assertEquals("Notification", MoneyCsv.source(txn(channels = setOf(Channel.NOTIFICATION))))
    assertTrue(rows(txn(own = true))[1].endsWith(",yes"))
  }

  @Test fun noTransactionIdOrMessageTextGoesOut() {
    val csv = MoneyCsv.build(listOf(txn()), karachi)
    assertFalse(csv.contains("TX123"))
    assertEquals(MoneyCsv.HEADER.size, rows(txn())[1].split(",").size)
  }

  @Test fun rangeBoundsAreLocalMonthsAndTheYear() {
    val now = at("2026-12-02T10:00:00")
    assertEquals(at("2026-12-01T00:00:00") to Long.MAX_VALUE, MoneyCsv.bounds(ExportRange.MONTH, now, karachi))
    assertEquals(at("2026-10-01T00:00:00"), MoneyCsv.bounds(ExportRange.THREE_MONTHS, now, karachi).first)
    assertEquals(at("2026-01-01T00:00:00"), MoneyCsv.bounds(ExportRange.YEAR, now, karachi).first)
    assertEquals(Long.MIN_VALUE, MoneyCsv.bounds(ExportRange.ALL, now, karachi).first)
    assertEquals(at("2025-11-01T00:00:00"), MoneyCsv.bounds(ExportRange.THREE_MONTHS, at("2026-01-15T10:00:00"), karachi).first)
    assertEquals(ExportRange.THREE_MONTHS, MoneyCsv.range("three_months"))
    assertNull(MoneyCsv.range("week"))
    assertEquals("inflow-money-three-months-2026-12-02.csv", MoneyCsv.fileName(ExportRange.THREE_MONTHS, now, karachi))
  }

  @Test fun theWarningIsPlain() {
    assertEquals("This file is plain text. Anyone who opens it can see your payments and balances.", MoneyCsv.WARNING)
  }
}
