package expo.modules.strongroomvault.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Seeded fuzzing of the CSV reader, the Google import and the Strongroom export's round trip through it. */
class CsvFuzzTest {
  private fun FuzzKit.table(): List<List<String>> {
    val t = List(1 + int(5)) { List(1 + int(6)) { junk(8) } }.map { it.toMutableList() }
    t[0][0] = t[0][0].trimStart('﻿') // a leading byte-order mark is dropped on purpose (Excel writes one)
    return t
  }

  @Test fun csvFuzzRoundTripsAndThrowsOnlyItsDocumentedError() {
    val f = FuzzKit(0x5eed0020)
    repeat(3000) {
      val table = f.table()
      val text = Csv.format(table)
      assertEquals(text, table, Csv.parse(text))
      val broken = f.mutate(text, Csv.format(f.table()))
      try {
        val rows = FuzzKit.timed(1000, { broken }) { Csv.parse(broken) }
        assertTrue(rows.all { it.isNotEmpty() })
      } catch (e: IllegalArgumentException) {
        assertEquals(broken, "a quoted field never ends", e.message)
      }
    }
  }

  @Test fun aLongFileParsesInLinearTime() {
    val text = Csv.format(List(20_000) { listOf("\"$it\"", "a,b", "x\ny") })
    assertEquals(20_000, FuzzKit.timed(3000, { "big csv" }) { Csv.parse(text) }.size)
  }

  private val google = Csv.format(
    listOf(
      listOf("name", "url", "username", "password", "note"),
      listOf("Example", "https://example.com/login", "me@example.com", "p,\"ss", "line1\nline2"),
      listOf("", "https://accounts.google.com", "me", "pw", ""),
      listOf("App", "android://AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8=@com.example.app/", "me", "pw", ""),
      listOf("Raw", "not a url", "me", "pw", ""),
    ),
  )
  private val strongroom = Csv.format(
    listOf(
      CsvExport.HEADER,
      listOf("Site", "https://example.org", "me", "pw", "", "login", "", "", "", "", "", "", "otpauth://totp/Site:me?secret=" + "A".repeat(32)),
      listOf("Card", "", "", "", "n", "card", "Ana", "4111111111111111", "13", "-5", "123", "", ""),
      listOf("Note", "", "", "", "text", "note", "", "", "", "", "", "", ""),
    ),
  )

  @Test fun googleImportFuzzThrowsOnlyImportErrorAndKeepsLoginsWellFormed() {
    val f = FuzzKit(0x5eed0021)
    repeat(2500) {
      var text = if (f.chance(0.5)) google else strongroom
      repeat(1 + f.int(3)) { text = f.mutate(text, if (f.chance(0.5)) google else strongroom) }
      val result = try {
        FuzzKit.timed(1000, { text }) { GoogleImport.parse(text, 1_700_000_000_000) }
      } catch (e: ImportError) {
        return@repeat
      }
      assertTrue(result.merged >= 0 && result.flagged in 0..result.logins.size)
      for (l in result.logins) {
        for (s in l.sites) assertTrue(s.host.isNotEmpty())
        l.totp?.let { assertNotNull(it, Otp.parse(it)) }
      }
    }
  }

  @Test fun fileBytesThatAreNotUtf8AreRefusedWithImportErrorOnly() {
    val f = FuzzKit(0x5eed0022)
    repeat(2000) {
      val bytes = f.mutate(google.toByteArray(Charsets.UTF_8) + "گوگل😀".toByteArray(Charsets.UTF_8))
      try {
        GoogleImport.text(bytes)
      } catch (e: ImportError) {
        // refused as not UTF-8
      }
    }
  }

  @Test fun exportThenImportFuzzGivesBackEveryLoginCardAndNote() {
    val f = FuzzKit(0x5eed0023)
    val hosts = listOf("example.com", "accounts.google.com", "xn--mgbh0fb.xn--kgbechtv", "a.b.co.uk:8443", "192.168.1.1")
    repeat(300) { round ->
      val entries = List(1 + f.int(6)) { i ->
        // Unique, visible names keep rows from merging, which the import does on purpose for Google's one-row-per-link files.
        val name = "n$round-$i " + f.junk(6)
        val note = if (f.chance(0.3)) "" else "x" + f.junk(10)
        when (f.int(3)) {
          0 -> Entry.Card(name, f.junk(6), f.junk(6), f.pick(listOf(null, 1, 12, 13)), f.pick(listOf(null, 2030, 31)), f.junk(4), note, 1)
          1 -> Entry.Note(name, note, 1)
          // Unique usernames too: two logins for one site and user with different passwords are flagged on purpose.
          else -> Entry.Login(
            name, "u$i " + f.junk(6), f.junk(10),
            sites = List(f.int(3)) { Site(f.chance(0.8), hosts[it]) },
            apps = emptyList(),
            note = note,
            updatedAt = 1,
            totp = if (f.chance(0.3)) "otpauth://totp/A:b?secret=" + "B".repeat(32) else null,
          )
        }
      }
      val csv = CsvExport.csv(entries)
      val back = GoogleImport.parse(csv, 1)
      val got = (back.logins + back.cardsAndNotes).toSet()
      // A login comes back once per link, as Google's own files hold it (CsvExportTest.roundTripsThroughTheImport).
      val want = entries.flatMap { e -> if (e is Entry.Login && e.sites.size > 1) e.sites.map { e.copy(sites = listOf(it)) } else listOf(e) }.toSet()
      fun show(e: Entry) = EntryJson.encode(e) // toString hides the secrets, so compare the JSON
      assertEquals(csv, want.map(::show).sorted(), got.map(::show).sorted())
    }
  }
}
