package expo.modules.strongroomvault.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Test

class NewPasswordsTest {
  private val site = Requester.Web(Site(true, "accounts.example.org"))
  private val elsewhere = Requester.Web(Site(true, "other.example"))
  private val old = "made-up-old-1"
  private val new = "Made-Up-New-Pw-29x"

  private fun login(password: String, vararg sites: Site = arrayOf(Site(true, "example.org")), username: String = "sam") =
    Entry.Login("Example", username, password, sites.toList(), emptyList(), "", 1)

  private fun fixing(now: String, made: String? = new) =
    Contents(mapOf("L" to login(now), "O" to login(old), "x" to login("unrelated-pw-8", Site(true, "third.example"))), mapOf("L" to Waiting("O", old, made, now, accepted = false)))

  private fun offers(v: Contents?, r: Requester = site, index: List<IndexItem> = emptyList(), limits: List<Int?> = listOf(null, null)) = NewPasswords.offers(v, index, r, limits)

  private fun saved(v: Contents, limits: List<Int?> = listOf(null)) = offers(v, limits = limits).map { it.password to it.username }

  @Test fun aSiteWithNothingWaitingGetsAFreshPassword() {
    for (v in listOf(Contents(mapOf("L" to login(old)), emptyMap()), null)) {
      val offer = offers(v).single()
      assertEquals(null, offer.username)
      assertEquals(20, offer.password.length)
    }
    assertEquals(null, offers(fixing(new), elsewhere).single().username)
    assertEquals(12, offers(fixing(new), elsewhere, limits = listOf(null, 12)).single().password.length)
  }

  // The site would take a fresh one that is saved nowhere, and accepting then deletes the old one.
  @Test fun aLoginWaitingForItsSiteOffersExactlyItsSavedNewPassword() {
    assertEquals(listOf(new to "sam"), saved(fixing(new)))
    assertEquals("the old one was put back in the login", listOf(new to "sam"), saved(fixing(old)))
    assertEquals("saved in the login since", listOf("later-made-up-6" to "sam"), saved(fixing("later-made-up-6")))
    assertEquals("the new one isn't on this phone", emptyList<Any>(), saved(fixing(old, made = null)))
    assertEquals("a box that would cut it", emptyList<Any>(), saved(fixing(new), listOf(null, new.length - 1)))
    assertEquals(listOf(new to "sam"), saved(fixing(new), listOf(new.length)))
  }

  @Test fun onceAcceptedTheSiteGetsFreshPasswordsAgain() {
    val v = Contents(mapOf("L" to login(old)), mapOf("L" to Waiting(null, null, new, old, accepted = true)))
    assertEquals(null, offers(v).single().username)
    assertEquals(listOf(false), v.index().map { it.fixing })
  }

  @Test fun aLockedVaultOffersNothingNewForASiteBeingFixed() {
    val index = fixing(new).index()
    assertEquals(emptyList<Any>(), offers(null, index = MatchIndex.decode(MatchIndex.encode(index))))
    assertEquals(1, offers(null, elsewhere, index).size)
    assertEquals(1, offers(null, index = Contents(mapOf("L" to login(new)), emptyMap()).index()).size)
  }

  @Test fun theIndexLeavesKeptPasswordsOutAndMarksTheLoginBeingFixed() {
    // Tied to the site by hand, so only the rule keeps it out.
    assertEquals(listOf("L" to true, "x" to false), fixing(new).index().map { it.id to it.fixing })
    val plain = MatchIndex.encode(Contents(mapOf("L" to login(new)), emptyMap()).index()).decodeToString()
    assertFalse("fixing" in plain)
    assertEquals(fixing(new).index(), MatchIndex.decode(MatchIndex.encode(fixing(new).index())))
  }
}
