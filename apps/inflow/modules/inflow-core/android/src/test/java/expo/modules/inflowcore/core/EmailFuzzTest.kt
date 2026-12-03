package expo.modules.inflowcore.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.Base64

/** Wave 16: Email.read (MIME through jakarta.mail, then HtmlText) on mutated bank emails and on messages generated from MIME's grammar. */
class EmailFuzzTest {
  private val at = 1_700_000_000_000L
  private fun eml(name: String) = String(javaClass.getResourceAsStream("/email/$name")!!.readBytes(), Charsets.ISO_8859_1)

  private fun invariants(raw: String) {
    val e = Email.read(raw.toByteArray(Charsets.ISO_8859_1), at) ?: return
    assertTrue("address '${Fuzz.show(e.fromAddress)}'", e.fromAddress.isNotEmpty() && e.fromAddress == e.fromAddress.trim())
    assertTrue("text is empty or untrimmed", e.text.isNotEmpty() && e.text == e.text.trim())
    e.fromName?.let { assertTrue("name '${Fuzz.show(it)}'", it.isNotEmpty() && it == it.trim()) }
    // The sender, subject and text are shown: no control character but a line break or a tab.
    for ((what, shown) in listOf("name" to e.fromName.orEmpty(), "subject" to e.subject, "text" to e.text)) {
      Fuzz.shownClean(shown)?.let { throw AssertionError("$what has a $it: \"${Fuzz.show(shown)}\"") }
    }
    assertEquals(at, e.at)
    // What the bank parser and the rest read from the text keeps its own invariants (BankParserFuzzTest).
    BankParser.parse(e.text)?.let { assertTrue(it.amountMinor >= 0) }
  }

  @Test fun mutatedBankEmailsNeverBreakTheReader() {
    val fixtures = listOf(eml("ubl.eml"), eml("alfalah.eml"))
    Fuzz.each("email mutant", Fuzz.mutants(16_501L, fixtures, 1500), limitMs = 500) { invariants(it) }
  }

  // Grammar: headers, charsets, transfer encodings, nesting and attachments around one known line.
  private val marker = "Transaction ID: 1430551744"

  private data class Message(val raw: String, val readable: Boolean)

  private fun b64(s: String, cs: String = "UTF-8") = Base64.getMimeEncoder().encodeToString(s.toByteArray(charset(cs)))

  private fun qp(s: String): String = s.toByteArray(Charsets.UTF_8).joinToString("") { b ->
    val c = b.toInt() and 0xFF
    if (c in 33..126 && c != '='.code) c.toChar().toString() else "=%02X".format(c)
  }

  private fun leaf(r: FuzzRng, body: String): Pair<String, Boolean> {
    val html = r.chance(50)
    val type = if (html) "text/html" else "text/plain"
    val content = if (html) "<html><body><p>Dear customer,</p><p>${body.replace("&", "&amp;")}</p></body></html>" else "Dear customer,\r\n$body"
    // An unknown charset drops only that part; a known one must read.
    val (charset, known) = r.pick(listOf("UTF-8" to true, "utf-8" to true, "ISO-8859-1" to true, "\"UTF-8\"" to true, "x-unknown-42" to false))
    val cs = if ("8859" in charset) Charsets.ISO_8859_1 else Charsets.UTF_8
    // The message is built as bytes held one per char (ISO-8859-1), as it comes off the wire.
    val (cte, encoded) = when (r.int(3)) {
      0 -> "8bit" to String(content.toByteArray(cs), Charsets.ISO_8859_1)
      1 -> "quoted-printable" to qp(content)
      else -> "base64" to b64(content, cs.name())
    }
    return "Content-Type: $type; charset=$charset\r\nContent-Transfer-Encoding: $cte\r\n\r\n$encoded\r\n" to known
  }

  private fun body(r: FuzzRng, depth: Int): Pair<String, Boolean> {
    if (depth == 0 || r.chance(35)) return leaf(r, r.pick(listOf(marker, "$marker \u2013 علی", "Amount PKR 1,700.00/- $marker")))
    val boundary = "b$depth-${r.int(1000)}"
    val parts = mutableListOf<Pair<String, Boolean>>()
    repeat(r.range(1, 3)) {
      parts += if (r.chance(20)) "Content-Type: application/pdf\r\nContent-Disposition: attachment; filename=\"a.pdf\"\r\nContent-Transfer-Encoding: base64\r\n\r\nJVBERi0xLjQK\r\n" to false
      else body(r, depth - 1)
    }
    val kind = r.pick(listOf("alternative", "mixed", "related"))
    val raw = "Content-Type: multipart/$kind; boundary=\"$boundary\"\r\n\r\npreamble\r\n" +
      parts.joinToString("") { "--$boundary\r\n${it.first}" } + "--$boundary--\r\n"
    return raw to parts.any { it.second }
  }

  private fun message(r: FuzzRng): Message {
    val from = r.pick(
      listOf(
        "\"UBL Digital\" <admin.ebanking@ubl.com.pk>", "=?UTF-8?B?${b64("بینک الفلاح")}?= <alerts@bankalfalah.com>",
        "alerts@bankalfalah.com", "<alerts@bankalfalah.com>", "  \"  Spaced  \"   <  x@y.pk  >  ", "=?UTF-8?Q?Caf=C3=A9_=E2=80=93_Shop?= <shop@x.pk>",
      ),
    )
    val subject = r.pick(
      listOf("Raast payment alert", "=?UTF-8?B?${b64("الرصید \u2013 😀")}?=", "=?UTF-8?Q?a=00b=1Bc?=", "x".repeat(2000), ""),
    )
    // Real mail nests a few levels; Email reads at most 8 (MAX_DEPTH), so a known line deeper than that may be left out.
    val depth = r.range(0, 6)
    val (b, readable) = body(r, depth)
    return Message("From: $from\r\nSubject: $subject\r\nMessage-ID: <m${r.int(100000)}@x>\r\nMIME-Version: 1.0\r\n$b", readable)
  }

  @Test fun generatedMessagesGiveBackTheirText() {
    val r = FuzzRng(16_502L)
    Fuzz.each("email grammar", List(1000) { message(r) }, limitMs = 500, describe = { Fuzz.show(it.raw, 1500) }) { m ->
      invariants(m.raw)
      if (m.readable) {
        val e = Email.read(m.raw.toByteArray(Charsets.ISO_8859_1), at)
        assertTrue("not read", e != null)
        assertTrue("known line lost: \"${Fuzz.show(e!!.text)}\"", marker in e.text.replace('\n', ' '))
      }
    }
  }

  @Test fun hostileStructureStaysQuick() {
    val r = FuzzRng(16_503L)
    fun nested(n: Int): String {
      var raw = "Content-Type: text/plain\r\n\r\nhello\r\n"
      for (i in 0 until n) raw = "Content-Type: multipart/mixed; boundary=\"q$i\"\r\n\r\n--q$i\r\n$raw--q$i--\r\n"
      return "From: a@b.pk\r\n$raw"
    }
    val manyParts = "From: a@b.pk\r\nContent-Type: multipart/mixed; boundary=\"z\"\r\n\r\n" +
      List(3000) { "--z\r\nContent-Type: text/plain\r\n\r\npart $it\r\n" }.joinToString("") + "--z--\r\n"
    val inputs = listOf(nested(20), nested(200), manyParts, "From: a@b.pk\r\n" + "X-H: v\r\n".repeat(20_000) + "\r\nbody",
      "From: a@b.pk\r\nSubject: " + "=?UTF-8?B?YQ==?= ".repeat(5000) + "\r\n\r\nbody", "From: " + "<".repeat(20_000) + "\r\n\r\nbody") +
      List(20) { Fuzz.mutate(r, nested(30), listOf(manyParts), 6) }
    Fuzz.each("email hostile", inputs, limitMs = 2000) { invariants(it) }
  }
}
