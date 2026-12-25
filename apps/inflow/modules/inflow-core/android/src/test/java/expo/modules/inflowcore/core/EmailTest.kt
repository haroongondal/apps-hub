package expo.modules.inflowcore.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.Random

class EmailTest {
  private val at = 1_700_000_000_000L

  private fun eml(name: String) = javaClass.getResourceAsStream("/email/$name")!!.readBytes()

  @Test fun readsHtmlEmail() {
    val e = Email.read(eml("ubl.eml"), at)!!
    assertEquals("UBL Digital", e.fromName)
    assertEquals("admin.ebanking@ubl.com.pk", e.fromAddress)
    assertEquals("Raast payment alert", e.subject)
    assertEquals("<ubl-1430551744@mail.ubl.example>", e.messageId)
    assertEquals(at, e.at)
    assertEquals(
      Parsed(Direction.OUT, 700000, "PKR", "UBL 33", "JAYISHA NOOR", "1430551744", accountPartial = true, at = java.time.ZonedDateTime.of(2026, 10, 23, 18, 53, 20, 0, java.time.ZoneId.of("Asia/Karachi")).toInstant().toEpochMilli()),
      BankParser.parse(e.text),
    )
  }

  @Test fun readsMultipartPrefersHtml() {
    val e = Email.read(eml("alfalah.eml"), at)!!
    assertEquals("email.notification@bankalfalah.com", e.fromAddress)
    assertEquals("Bank Alfalah – Transaction Successful", e.subject)
    assertFalse(e.text.contains("View this email in HTML"))
    assertEquals(
      Parsed(Direction.OUT, 170000, "PKR", "Alfalah 2310", null, "FT263160G6MC4S12"),
      BankParser.parse(e.text)?.copy(at = null),
    )
  }

  @Test fun unreadableIsNull() {
    assertNull(Email.read(ByteArray(300).also { Random(7).nextBytes(it) }, at))
    val attachmentOnly = """From: a@b.example
Subject: scan
MIME-Version: 1.0
Content-Type: multipart/mixed; boundary="x"

--x
Content-Type: application/pdf
Content-Disposition: attachment; filename="a.pdf"
Content-Transfer-Encoding: base64

JVBERi0xLjQK
--x--
"""
    assertNull(Email.read(attachmentOnly.toByteArray(), at))
  }

  private fun email(messageId: String?, from: String = "a@b.example", subject: String = "s", t: Long = at) =
    RawEmail(messageId, null, from, subject, "body", t)

  @Test fun hashUsesMessageIdElseFields() {
    assertEquals(Email.hash(email("<m1>", from = "x@y.example", t = 1)), Email.hash(email("<m1>", subject = "other", t = 2)))
    assertNotEquals(Email.hash(email("<m1>")), Email.hash(email("<m2>")))
    assertEquals(Email.hash(email(null)), Email.hash(email(null)))
    assertNotEquals(Email.hash(email(null)), Email.hash(email(null, t = at + 1)))
    assertNotEquals(Email.hash(email(null)), Email.hash(email(null, subject = "t")))
    assertNotEquals(Email.hash(email(null)), Email.hash(email(null, from = "c@d.example")))
  }

  @Test fun captureFollowsTheContract() {
    val c = Email.capture(RawEmail("<m>", "UBL Digital", "u@ubl.example", "Subj", "Body", at), "Gmail")
    assertEquals(Email.GMAIL, c.pkg)
    assertEquals("UBL Digital", c.sender)
    assertEquals(senderKey(Email.GMAIL, "UBL Digital"), c.senderKey)
    assertNull(c.conversationKey)
    assertEquals("Subj", c.title)
    assertEquals("Body", c.text)
    assertEquals(at, c.postedAt)
    assertFalse(c.deletedPlaceholder)
    assertEquals("u@ubl.example", Email.capture(RawEmail("<m>", null, "u@ubl.example", "S", "B", at), "Gmail").sender)
  }

  private fun parsed(account: String, partial: Boolean) =
    Parsed(Direction.OUT, 700000, "PKR", account, "X", null, accountPartial = partial)

  @Test fun partialAccountResolves() {
    val r = Accounts.resolve(parsed("UBL 33", true), listOf("UBL 1733", "Alfalah 2310"))
    assertEquals("UBL 1733", r.account)
    assertFalse(r.accountPartial)
  }

  @Test fun partialAccountAmbiguousStays() {
    val p = parsed("UBL 33", true)
    assertEquals(p, Accounts.resolve(p, listOf("UBL 1733", "UBL 9933")))
    assertEquals(p, Accounts.resolve(p, listOf("UBL 33", "Alfalah 2333")))
    assertEquals(p, Accounts.resolve(p, emptyList()))
  }

  @Test fun fullAccountUntouched() {
    val p = parsed("UBL 1733", false)
    assertEquals(p, Accounts.resolve(p, listOf("UBL 9933")))
    assertTrue(Accounts.resolve(p, listOf("UBL 1733")).account == "UBL 1733")
    assertNotNull(p)
  }

  private fun from(address: String, name: String? = null) = RawEmail("<m>", name, address, "s", "body", at)

  @Test fun spoofedSendersDoNotMatchAnAddressQuery() {
    val q = "admin.ebanking@ubl.com.pk"
    assertTrue(Email.fromMatches(from("admin.ebanking@ubl.com.pk"), q))
    assertTrue(Email.fromMatches(from("Admin.Ebanking@UBL.com.pk"), " $q "))
    assertFalse(Email.fromMatches(from("admin.ebanking@ubl.com.pk.evil.example"), q))
    assertFalse(Email.fromMatches(from("x@evil.example", "\"admin.ebanking@ubl.com.pk\""), q))
  }

  @Test fun aDomainQueryMatchesTheWholeDomainOnly() {
    val q = "@bankalfalah.com"
    assertTrue(Email.fromMatches(from("email.notification@bankalfalah.com"), q))
    assertTrue(Email.fromMatches(from("Alerts@BankAlfalah.com"), " $q "))
    assertFalse(Email.fromMatches(from("x@evil-bankalfalah.com"), q))
    assertFalse(Email.fromMatches(from("x@mail.bankalfalah.com"), q))
  }

  @Test fun aNameQueryMatchesNameOrAddress() {
    assertTrue(Email.fromMatches(from("a@b.example", "Bank Alfalah"), "alfalah"))
    assertTrue(Email.fromMatches(from("alfalah@b.example"), "Alfalah"))
    assertFalse(Email.fromMatches(from("a@b.example", "UBL Digital"), "alfalah"))
  }

  private val session = jakarta.mail.Session.getInstance(java.util.Properties())

  private fun failing(error: () -> Exception) = object : jakarta.mail.internet.MimeMessage(session) {
    override fun getSize(): Int = 10
    override fun writeTo(os: java.io.OutputStream) { throw error() }
  }

  // G3: a failed download is tried again later; a message gone or too big is dropped at once.
  @Test fun aFailedDownloadIsWorthAnotherTryButGoneOrTooBigIsNot() {
    assertEquals(Email.Download.Failed, Email.download(failing { jakarta.mail.MessagingException("bad part") }, 1000))
    assertEquals(Email.Download.Dropped, Email.download(failing { jakarta.mail.MessageRemovedException("gone") }, 1000))
    assertEquals(Email.Download.Dropped, Email.download(failing { jakarta.mail.MessagingException("bad part") }, 5))
  }

  @Test fun anUndownloadableMessageIsSkipped() {
    assertNull(Email.fromMessage(failing { jakarta.mail.MessagingException("bad part") }, 1000))
    assertNull(Email.fromMessage(failing { jakarta.mail.MessageRemovedException("gone") }, 1000))
    assertNull(Email.fromMessage(failing { jakarta.mail.MessagingException("bad part") }, 5))
  }

  @Test fun aLostConnectionStillEndsTheRun() {
    assertThrows(jakarta.mail.FolderClosedException::class.java) {
      Email.fromMessage(failing { jakarta.mail.FolderClosedException(null as jakarta.mail.Folder?, "closed") }, 1000)
    }
    assertThrows(jakarta.mail.StoreClosedException::class.java) {
      Email.fromMessage(failing { jakarta.mail.StoreClosedException(null as jakarta.mail.Store?, "closed") }, 1000)
    }
  }

  @Test fun noBreakSpaceOnThePlainTextPathParses() {
    val body = Samples.ALFALAH_EMAIL.replace("PKR 1,700.00/-", "PKR\u00A01,700.00/-")
    val raw = "From: a@b.example\nSubject: s\nMIME-Version: 1.0\nContent-Type: text/plain; charset=UTF-8\nContent-Transfer-Encoding: 8bit\n\n$body"
    assertEquals(170000L, BankParser.parse(Email.read(raw.toByteArray(Charsets.UTF_8), at)!!.text)?.amountMinor)
  }

  private fun nested(levels: Int): ByteArray {
    val sb = StringBuilder("From: UBL <admin.ebanking@ubl.com.pk>\r\nSubject: alert\r\nMIME-Version: 1.0\r\n")
    for (i in 0 until levels) sb.append("Content-Type: multipart/mixed; boundary=b$i\r\n\r\n--b$i\r\n")
    sb.append("Content-Type: text/plain\r\n\r\nhi\r\n")
    for (i in levels - 1 downTo 0) sb.append("--b$i--\r\n")
    return sb.toString().toByteArray()
  }

  // Each multipart level makes the parser scan the rest of the message again, so deep nesting was quadratic.
  @Test fun deeplyNestedMultipartIsRefusedQuickly() {
    val raw = nested(20_000)
    assertTrue(raw.size < 2 * 1024 * 1024)
    val t0 = System.nanoTime()
    val r = try { Email.read(raw, at) } catch (t: Throwable) { throw AssertionError("read threw ${t.javaClass.name}", t) }
    val ms = (System.nanoTime() - t0) / 1_000_000
    assertNull(r)
    assertTrue("took $ms ms", ms < 5_000)
  }

  @Test fun eightLevelsOfMultipartStillRead() {
    assertEquals("hi", Email.read(nested(8), at)?.text)
    assertNull(Email.read(nested(9), at))
  }

  // Wave 16 fuzz: an encoded word put a NUL and an ESC into the shown subject, and a plain part kept its CRLF line ends and raw controls.
  @Test fun theNameSubjectAndTextHoldNoControlCharacter() {
    val raw = "From: =?UTF-8?Q?Ali=07_Khan?= <a@b.pk>\r\nSubject: =?UTF-8?Q?a=00b=1Bc=0Ad?=\r\nMIME-Version: 1.0\r\n" +
      "Content-Type: text/plain; charset=UTF-8\r\n\r\nDear customer,\r\nPKR 5\u0000 paid\r\n"
    val e = Email.read(raw.toByteArray(Charsets.ISO_8859_1), at)!!
    assertEquals("Ali Khan", e.fromName)
    assertEquals("abc d", e.subject)
    assertEquals("Dear customer,\nPKR 5 paid", e.text)
  }
}
