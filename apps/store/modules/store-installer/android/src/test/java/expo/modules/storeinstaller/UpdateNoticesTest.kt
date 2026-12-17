package expo.modules.storeinstaller

import expo.modules.storeinstaller.UpdateNotices.Outdated
import org.junit.Assert.assertEquals
import org.junit.Test

class UpdateNoticesTest {
  private val a5 = Outdated("pkg.a", "A", 5)
  private val b2 = Outdated("pkg.b", "B", 2)

  @Test fun announcesAnewVersionOnce() {
    val first = UpdateNotices.decide(listOf(a5), emptyMap())
    assertEquals(listOf(a5), first.toNotify)
    val second = UpdateNotices.decide(listOf(a5), first.remembered)
    assertEquals(emptyList<Outdated>(), second.toNotify)
  }

  @Test fun announcesAgainForAHigherVersion() {
    val remembered = UpdateNotices.decide(listOf(a5), emptyMap()).remembered
    val next = UpdateNotices.decide(listOf(Outdated("pkg.a", "A", 6)), remembered)
    assertEquals(1, next.toNotify.size)
    assertEquals(mapOf("pkg.a" to 6L), next.remembered)
  }

  @Test fun onlyTheNewAppIsAnnounced() {
    val remembered = UpdateNotices.decide(listOf(a5), emptyMap()).remembered
    assertEquals(listOf(b2), UpdateNotices.decide(listOf(a5, b2), remembered).toNotify)
  }

  @Test fun anUpdatedAppIsForgottenSoAFutureReleaseAnnouncesAgain() {
    val remembered = UpdateNotices.decide(listOf(a5, b2), emptyMap()).remembered
    val after = UpdateNotices.decide(listOf(b2), remembered)
    assertEquals(mapOf("pkg.b" to 2L), after.remembered)
    assertEquals(1, UpdateNotices.decide(listOf(Outdated("pkg.a", "A", 6), b2), after.remembered).toNotify.size)
  }

  @Test fun aRollbackDoesNotRepeatButANewerReleaseAfterItDoes() {
    val remembered = mapOf("pkg.a" to 22L)
    val rolled = UpdateNotices.decide(listOf(Outdated("pkg.a", "A", 21)), remembered)
    assertEquals(emptyList<Outdated>(), rolled.toNotify)
    assertEquals(mapOf("pkg.a" to 21L), rolled.remembered)
    assertEquals(1, UpdateNotices.decide(listOf(Outdated("pkg.a", "A", 22)), rolled.remembered).toNotify.size)
  }

  @Test fun roundTripsThroughText() {
    val m = mapOf("pkg.a" to 5L, "pkg.b" to 2L)
    assertEquals(m, UpdateNotices.decode(UpdateNotices.encode(m)))
    assertEquals(emptyMap<String, Long>(), UpdateNotices.decode(null))
    assertEquals(mapOf("pkg.a" to 5L), UpdateNotices.decode("junk,pkg.a=5,=3,x=y"))
  }

  @Test fun decodeSkipsBadNumbersAndKeepsTheLastOfARepeat() {
    assertEquals(mapOf("pkg.a" to 7L), UpdateNotices.decode("pkg.a=5,pkg.a=7,pkg.b=99999999999999999999,pkg.c=-,pkg.d="))
    assertEquals(emptyMap<String, Long>(), UpdateNotices.decode(""))
    assertEquals("", UpdateNotices.encode(emptyMap()))
  }

  @Test fun nothingOutdatedForgetsEverything() {
    val d = UpdateNotices.decide(emptyList(), mapOf("pkg.a" to 5L))
    assertEquals(emptyList<Outdated>(), d.toNotify)
    assertEquals(emptyMap<String, Long>(), d.remembered)
  }

  @Test fun checksThePackageCompiledInForTheIdNeverTheManifestClaim() {
    val siblings = mapOf("netlens" to "app.netlens", "deputy" to "com.haroon.deputy")
    assertEquals("app.netlens", UpdateNotices.packageFor("netlens", siblings))
    assertEquals("com.haroon.store", UpdateNotices.packageFor("store", siblings))
    // An id the Store cannot install (a newer app, or the retired notch) is not announced.
    assertEquals(null, UpdateNotices.packageFor("notch", siblings))
    assertEquals(null, UpdateNotices.packageFor("", siblings))
  }

  @Test fun announcesOnlyAnOlderCopySignedWithThePinnedKey() {
    val pin = listOf(UpdateNotices.SIGNING_CERT_SHA256)
    assertEquals(Outdated("pkg.a", "A", 5), UpdateNotices.outdated("pkg.a", "A", 4, pin, 5))
    assertEquals(Outdated("pkg.a", "A", 5), UpdateNotices.outdated("pkg.a", "A", 4, listOf("0".repeat(64)) + pin, 5))
    // Signed with another key (a debug build, say): Store cannot update it, so nothing is announced.
    assertEquals(null, UpdateNotices.outdated("pkg.a", "A", 4, listOf("0".repeat(64)), 5))
    assertEquals(null, UpdateNotices.outdated("pkg.a", "A", 4, emptyList(), 5))
    assertEquals(null, UpdateNotices.outdated("pkg.a", "A", 4, listOf(UpdateNotices.SIGNING_CERT_SHA256.uppercase()), 5))
    // Not installed, up to date, or newer.
    assertEquals(null, UpdateNotices.outdated("pkg.a", "A", null, pin, 5))
    assertEquals(null, UpdateNotices.outdated("pkg.a", "A", 5, pin, 5))
    assertEquals(null, UpdateNotices.outdated("pkg.a", "A", 6, pin, 5))
  }
}
