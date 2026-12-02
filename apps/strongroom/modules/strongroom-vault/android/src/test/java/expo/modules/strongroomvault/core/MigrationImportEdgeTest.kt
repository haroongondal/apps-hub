package expo.modules.strongroomvault.core

import expo.modules.strongroomvault.core.MigrationImport.Existing
import expo.modules.strongroomvault.core.MigrationImport.Item
import expo.modules.strongroomvault.core.MigrationImport.Params
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** Wave 7: the Authenticator import's review on edges the format tests don't reach. */
class MigrationImportEdgeTest {
  private fun params(secret: Int, name: String?, issuer: String?, type: Long = 2) =
    Params(ByteArray(20) { (it + secret).toByte() }, name, issuer, algorithm = 1, digits = 1, type = type, counter = 0)

  private fun batch(vararg p: Params) = MigrationImport.Batch(p.toList(), version = 1, batchSize = 1, batchIndex = 0)

  private fun MigrationImport.Review.total() = created + attached + duplicates + hotp + bad

  @Test fun twoCodesForOneLoginAttachOnlyOnce() {
    // Two GitHub codes for the same account (an old and a re-enrolled one): the login can take only one, so the
    // second becomes a new login instead of silently overwriting the first at commit.
    val existing = listOf(Existing("L1", "GitHub", "bob", null))
    val r = MigrationImport.review(listOf(batch(params(1, "bob", "GitHub"), params(50, "bob", "GitHub"))), existing)
    val attaches = r.items.filterIsInstance<Item.Attach>()
    assertEquals(1, attaches.size)
    assertEquals(1, r.attached)
    assertEquals(1, r.created)
    assertEquals(2, r.total())
  }

  @Test fun everyCodeIsCountedSomewhere() {
    // A name that is only a colon leaves neither an issuer nor an account; it is refused and counted, never dropped silently.
    val r = MigrationImport.review(
      listOf(batch(params(1, ":", null), params(2, "ok@example.com", "Site"), params(3, "c", null, type = 1))),
      emptyList(),
    )
    assertEquals(3, r.total())
    assertEquals(1, r.bad)
  }

  @Test fun aNamelessCodeDoesNotTakeItsSecretFromALaterNamedCopy() {
    val r = MigrationImport.review(listOf(batch(params(7, ":", null), params(7, "bob@example.com", "Site"))), emptyList())
    assertEquals(1, r.bad)
    assertEquals(0, r.duplicates)
    assertEquals(1, r.created)
    assertEquals("bob@example.com", (r.items.single() as Item.Create).username)
  }

  @Test fun urduAndEmojiNamesRoundTripThroughTheStoredUri() {
    val r = MigrationImport.review(listOf(batch(params(1, "علی 🔐", "بینک الفلاح"))), emptyList())
    val item = r.items.single() as Item.Create
    assertEquals("بینک الفلاح", item.loginName)
    assertEquals("علی 🔐", item.username)
    val t = Otp.parse(item.totp)!!
    assertEquals("بینک الفلاح", t.issuer)
    assertEquals("علی 🔐", t.account)
  }

  @Test fun attachMatchesUnicodeNamesWithoutCase() {
    val existing = listOf(Existing("L1", " Straße ", "ÄLICE", null))
    val r = MigrationImport.review(listOf(batch(params(1, "älice", "STRASSE"), params(2, "älice", "straße"))), existing)
    // Plain case folding: "STRASSE" is not "Straße", but "straße" is.
    assertEquals(1, r.attached)
    assertEquals("L1", (r.items.single { it is Item.Attach } as Item.Attach).loginId)
  }

  @Test fun anIssuerWithAColonKeepsTheAccountWhole() {
    // The label splits at its first colon, so the issuer's own colon must not move part of it into the username.
    for (name in listOf("bob@example.com", "Microsoft: Outlook:bob@example.com")) {
      val r = MigrationImport.review(listOf(batch(params(1, name, "Microsoft: Outlook"))), emptyList())
      val item = r.items.single() as Item.Create
      assertEquals(name, "Microsoft: Outlook", item.loginName)
      assertEquals(name, "bob@example.com", item.username)
      assertEquals(name, "bob@example.com", Otp.parse(item.totp)!!.account)
    }
  }

  @Test fun theSameSecretTwiceIsOneCodeAndOneDuplicate() {
    val r = MigrationImport.review(listOf(batch(params(1, "a", "X"), params(1, "b", "Y"))), emptyList())
    assertEquals(1, r.created)
    assertEquals(1, r.duplicates)
  }

  @Test fun batchesAreReviewedInIndexOrderWhateverTheScanOrder() {
    val second = MigrationImport.Batch(listOf(params(1, "late", "X")), 1, 2, 1)
    val first = MigrationImport.Batch(listOf(params(1, "early", "X")), 1, 2, 0)
    val r = MigrationImport.review(listOf(second, first), emptyList())
    assertEquals("early", (r.items.single() as Item.Create).username)
    assertTrue(r.duplicates == 1)
  }
}
