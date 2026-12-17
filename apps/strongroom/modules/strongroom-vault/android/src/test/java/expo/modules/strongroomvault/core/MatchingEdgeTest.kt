package expo.modules.strongroomvault.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Wave 7: which saved sites fill which pages, on lookalike, IDN, IP, port and public-suffix edges. */
class MatchingEdgeTest {
  private fun fills(saved: String, page: String, savedHttps: Boolean = true, pageHttps: Boolean = true) =
    Matching.matches(listOf(Site(savedHttps, saved)), emptyList(), Requester.Web(Site(pageHttps, page)))

  @Test fun subdomainsOfTheSameSiteFill() {
    assertTrue(fills("example.com", "login.example.com"))
    assertTrue(fills("a.example.co.uk", "b.example.co.uk"))
    assertTrue(fills("EXAMPLE.COM.", "example.com"))
  }

  @Test fun lookalikesNeverFill() {
    for (page in listOf("example.com.evil.com", "evil-example.com", "examp1e.com", "еxample.com", "exämple.com", "example.co", "xn--exmple-cua.com")) {
      assertFalse(page, fills("example.com", page))
    }
  }

  @Test fun publicSuffixNeighboursNeverFill() {
    assertFalse(fills("example.co.uk", "other.co.uk"))
    assertFalse(fills("alice.github.io", "bob.github.io"))
    assertTrue(fills("alice.github.io", "www.alice.github.io"))
    // A bare public suffix has no registrable domain: only itself.
    assertNull(Matching.registrableDomain("co.uk"))
    assertTrue(fills("co.uk", "co.uk"))
    assertFalse(fills("co.uk", "example.co.uk"))
  }

  @Test fun internationalNamesMatchTheirPunycode() {
    assertTrue(fills("bücher.de", "xn--bcher-kva.de"))
    assertTrue(fills("BÜCHER.de", "www.bücher.de"))
    assertTrue(fills("مثال.إختبار", "www.مثال.إختبار"))
    // IDNA2003 would fold ß onto ss; such hosts match nothing rather than the wrong site.
    assertFalse(fills("fass.de", "faß.de"))
    assertFalse(fills("faß.de", "faß.de"))
  }

  @Test fun httpsSavedNeverFillsHttpButHttpSavedFillsHttps() {
    assertFalse(fills("example.com", "example.com", savedHttps = true, pageHttps = false))
    assertTrue(fills("example.com", "example.com", savedHttps = false, pageHttps = true))
  }

  @Test fun addressesAndIntranetNamesMatchOnlyThemselvesPortIncluded() {
    assertTrue(fills("192.168.1.1", "192.168.1.1"))
    assertFalse(fills("192.168.1.1", "192.168.1.10"))
    assertFalse(fills("192.168.1.1", "192.168.1.1:8080"))
    assertFalse(fills("192.168.1.1", "1.168.192.in-addr.arpa"))
    assertTrue(fills("[::1]", "[::1]"))
    assertFalse(fills("[::1]", "[::2]"))
    assertFalse(fills("localhost", "localhost:3000"))
    assertTrue(fills("nas.local:5001", "nas.local:5001"))
  }

  @Test fun aPortOnARealDomainDoesNotMatter() {
    // Ruling: sites with a registrable domain match on that domain alone, as browsers' password managers do.
    assertTrue(fills("example.com:8443", "example.com"))
  }

  @Test fun urlsReadTheHostABrowserWouldOpen() {
    assertEquals(Site(true, "example.com"), Matching.siteFromUrl("https://user:pw@evil.com@example.com/login"))
    assertEquals(Site(true, "example.com"), Matching.siteFromUrl("https://example.com\\@evil.com/"))
    assertEquals(Site(true, "example.com"), Matching.siteFromUrl("HTTPS://EXAMPLE.COM:443/x"))
    assertEquals(Site(false, "example.com:8080"), Matching.siteFromUrl("http://example.com:8080"))
    assertNull(Matching.siteFromUrl("javascript:alert(1)//https://example.com"))
    assertNull(Matching.siteFromUrl("https://exa mple.com/"))
    assertNull(Matching.siteFromUrl("https://example.com:99999/"))
    assertNull(Matching.siteFromUrl("https://:443/"))
  }
}
