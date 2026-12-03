package expo.modules.inflowcore.core

import jakarta.mail.AuthenticationFailedException
import jakarta.mail.MessagingException
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** Wave 16: the pure parts of the Gmail sync: the retry list kept in meta (GmailRetry) and the server's refusal text (GmailPolicy). */
class GmailFuzzTest {
  private fun pending(r: FuzzRng): Map<String, GmailRetry.Pending> =
    List(r.range(0, 4)) {
      r.pick(listOf("@ubl.com.pk", "alerts@bankalfalah.com", "UBL Digital", "\"quoted\" \\ name", "بینک", "")) to
        GmailRetry.Pending(r.long(Long.MAX_VALUE), List(r.range(0, 5)) { r.long(1L shl 32) to r.int(GmailRetry.MAX_RETRIES) }.toMap())
    }.toMap()

  @Test fun theRetryListRoundTripsAndKeepsItsCounts() {
    val r = FuzzRng(16_601L)
    Fuzz.each("retry round trip", List(2000) { pending(r) }) { all ->
      val json = GmailRetry.format(all)
      val kept = all.filterValues { it.tries.isNotEmpty() }
      if (kept.isEmpty()) assertEquals(null, json) else assertEquals(kept, GmailRetry.parse(json))
      for ((_, p) in kept) {
        assertEquals(p.tries.keys.sorted(), GmailRetry.due(p, p.validity))
        assertEquals(emptyList<Long>(), GmailRetry.due(p, p.validity xor 1))
        val outcomes = p.tries.keys.associateWith { GmailRetry.Outcome.values()[r.int(3)] }
        val (next, givenUp) = GmailRetry.next(p, p.validity, outcomes, listOf(r.long(1L shl 32)))
        assertTrue(givenUp in 0..p.tries.size)
        assertTrue("a count past the limit", next.tries.values.all { it in 0 until GmailRetry.MAX_RETRIES })
      }
    }
  }

  // The meta row is ours, but a half-written or old one must never stop the sync: anything unreadable is an empty list.
  @Test fun aBrokenRetryListReadsAsEmptyOrWhole() {
    val r = FuzzRng(16_602L)
    val fixtures = List(20) { GmailRetry.format(pending(r)) ?: "{}" } + listOf("{\"a\":{\"v\":1,\"u\":{\"5\":9999999999}}}", "[", "null", "{\"a\":1}", "")
    Fuzz.each("retry mutant", Fuzz.mutants(16_603L, fixtures, 3000) + listOf("[".repeat(50_000), "{\"a\":".repeat(20_000))) { json ->
      val all = GmailRetry.parse(json)
      // Whatever it read is a list format can write and parse back to itself.
      val again = GmailRetry.format(all)
      if (again != null) assertEquals(all.filterValues { it.tries.isNotEmpty() }, GmailRetry.parse(again))
    }
  }

  @Test fun anyRefusalTextGetsOneOfTheThreeCopies() {
    val texts = Fuzz.mutants(
      16_604L,
      listOf(
        "[AUTHENTICATIONFAILED] Invalid credentials (Failure)", "[ALERT] Application-specific password required: https://support.google.com/accounts/answer/185833 (Failure)",
        "[UNAVAILABLE] Temporary System Problem. Try again later", "", "* BYE",
      ),
      2000,
    )
    val copies = setOf(GmailPolicy.AUTH_ERROR, GmailPolicy.APP_PASSWORD_ERROR, GmailPolicy.NETWORK_ERROR)
    Fuzz.each("policy", texts) { text ->
      val auth = GmailPolicy.errorCopy(AuthenticationFailedException(text))
      assertTrue(auth in copies)
      assertEquals(GmailPolicy.NETWORK_ERROR, GmailPolicy.errorCopy(MessagingException(text)))
      assertEquals(auth == GmailPolicy.NETWORK_ERROR, GmailPolicy.scheduledMayRun(auth))
    }
  }
}
