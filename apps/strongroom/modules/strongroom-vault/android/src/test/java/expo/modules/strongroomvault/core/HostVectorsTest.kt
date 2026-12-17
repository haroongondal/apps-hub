package expo.modules.strongroomvault.core

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The extension's host-vectors.test.ts reads this same file: 6,000 seeded hosts with the browser's URL host rules' answers
 * (WHATWG, UTS #46 non-transitional with CheckBidi and CheckJoiners). The phone must agree on every one.
 */
class HostVectorsTest {
  private val file = Json.parseToJsonElement(javaClass.classLoader!!.getResource("host-vectors.json")!!.readText()).jsonObject
  private fun section(key: String) = file[key]!!.jsonArray.map { r -> r.jsonArray.map { it.jsonPrimitive.contentOrNull } }
  private val rows = section("rows")

  @Test fun pinnedRowsMatchToo() {
    // xn--paypal- decodes to plain ASCII, which UTS #46 refuses; the phone fails safe there (Node 22 takes it).
    val pinned = section("pinned")
    assertEquals(listOf("xn--paypal-.com", null, null, "xn--paypal-.com", "xn--paypal-.com"), pinned.single())
    for ((host, n, d) in pinned) assertEquals(host, listOf(n, d), listOf(Matching.normalizeHost(host!!), Matching.registrableDomain(host)))
  }

  @Test fun theFuzzComparisonWithTheBrowserRulesHasNoDisagreements() {
    assertEquals(6000, rows.size)
    val wrong = rows.filter { (host, n, d) -> Matching.normalizeHost(host!!) != n || Matching.registrableDomain(host) != d }
    assertEquals("${wrong.size} disagreements: ${wrong.take(5)}", 0, wrong.size)
  }

  @Test fun loginsTheOldRulesSavedStillMatchWhatBrowsersSend() {
    // Hosts as IDNA2003 stored them: matching normalizes a saved host again on every read, so no migration is needed.
    fun matches(saved: String, requested: String) = Matching.matches(listOf(Site(true, saved)), emptyList(), Requester.Web(Site(true, requested)))
    for ((saved, requested) in listOf(
      "example.com" to "www.example.com",
      "accounts.google.com" to "mail.google.com",
      "xn--bcher-kva.de" to "www.bücher.de",
      "xn--bcher-kva.de" to "xn--bcher-kva.de",
      "xn--mgbh0fb.xn--kgbechtv" to "مثال.إختبار",
      "a.b.co.uk:8443" to "a.b.co.uk:8443",
      "192.168.1.1" to "192.168.1.1",
      "[::1]" to "[::1]",
      "router.local" to "router.local",
      "intranet" to "INTRANET",
    )) assertTrue("$saved for $requested", matches(saved, requested))
    assertFalse(matches("192.168.1.1", "192.168.1.2"))
  }

  @Test fun theBrowserRulesInPlaces() {
    assertEquals("xn--e28h.example", Matching.normalizeHost("😀.example")) // IDNA2003 refused emoji; browsers take them
    assertEquals("0.0.0.127", Matching.normalizeHost("127")) // a host that ends in a number is an IPv4 address
    assertEquals("192.168.0.1", Matching.normalizeHost("0xC0.0250.1"))
    assertNull(Matching.normalizeHost("xn--a.example")) // invalid punycode
    assertNull(Matching.normalizeHost("xn--.example"))
    assertNull(Matching.normalizeHost("مثال.a-")) // RFC 5893: an LTR label in a right-to-left domain ends in a letter or digit
    assertNull(Matching.normalizeHost("b".repeat(250) + ".com")) // longer than 253
    assertEquals("example.com", Matching.normalizeHost("example.com.")) // one trailing dot dropped, as the extension does
    assertNull(Matching.normalizeHost("faß.de")) // deviations still match nothing, on both sides
  }
}
