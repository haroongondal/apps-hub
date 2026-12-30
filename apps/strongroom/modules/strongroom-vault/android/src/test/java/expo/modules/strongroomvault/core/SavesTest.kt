package expo.modules.strongroomvault.core

import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

class SavesTest {
  private val fast = KdfParams(1024, 1, 1)
  private val cert = "c".repeat(64)
  private val appId = AppId("com.bank", cert)
  private val site = Requester.Web(Site(true, "login.example.com"))
  private val store = MemoryRecordStore()
  private var wall = 1_700_000_000_000L
  private val vault = Vault(store, { wall }, { 0L })

  // Not encryption: just enough structure for openAll to tell a sealed blob from garbage.
  private val sealer = object : Sealer {
    override fun seal(plain: ByteArray) = byteArrayOf(1) + ByteArray(plain.size) { (plain[it].toInt() xor 0x5a).toByte() }

    override fun open(sealed: ByteArray): ByteArray? =
      if (sealed.isEmpty() || sealed[0] != 1.toByte()) null else ByteArray(sealed.size - 1) { (sealed[it + 1].toInt() xor 0x5a).toByte() }
  }

  private val throwingSealer = object : Sealer {
    override fun seal(plain: ByteArray): ByteArray = throw java.security.GeneralSecurityException("key gone")

    override fun open(sealed: ByteArray): ByteArray? = throw java.security.GeneralSecurityException("key gone")
  }

  @Before fun lowerKdfFloor() {
    KdfParams.testFloor = fast
    vault.setUp("correct horse battery staple".toCharArray(), ByteArray(20) { (it + 1).toByte() }, fast)
  }

  @After fun clearKdfFloor() {
    KdfParams.testFloor = null
  }

  private fun pending(r: Requester = site, username: String = "me", password: String = "pw-1", at: Long = 1, label: String = "Example") =
    PendingSave(r, label, username, password, at)

  private fun logins() = vault.all().values.filterIsInstance<Entry.Login>()

  private fun item(id: String, username: String, sites: List<Site> = emptyList(), apps: List<AppLink> = emptyList()) =
    IndexItem(id, "n$id", username, sites, apps)

  @Test fun sameRequesterAndUsernameIsUpdate() {
    val index = listOf(item("x", "me", sites = listOf(Site(true, "example.com"))))
    assertEquals(SaveAction.Update("x"), Saves.decide(index, site, "me", "Example"))
  }

  @Test fun newUsernameIsCreate() {
    val index = listOf(item("x", "me", sites = listOf(Site(true, "example.com"))))
    assertEquals(SaveAction.Create("Example"), Saves.decide(index, site, "other", "Example"))
    assertEquals(SaveAction.Create("Example"), Saves.decide(emptyList(), site, "me", "Example"))
  }

  // The extension compares the same way (strongroom-core sameUsername), so a sign-in saved on either end updates the one login.
  @Test fun usernamesIgnoreCaseAndEdgeSpacesAsTheExtensionDoes() {
    val index = listOf(item("x", "Me@Example.com", sites = listOf(Site(true, "example.com"))))
    assertEquals(SaveAction.Update("x"), Saves.decide(index, site, " me@example.com ", "L"))
    assertEquals(SaveAction.Create("L"), Saves.decide(index, site, "me2@example.com", "L"))
  }

  // "Bob" and "bob" as two accounts: the exact one is updated, and with no exact one neither is guessed.
  @Test fun aCaseTwinIsNeverOverwrittenSilently() {
    val s = listOf(Site(true, "example.com"))
    val index = listOf(item("lower", "bob", sites = s), item("upper", "Bob", sites = s))
    assertEquals(SaveAction.Update("upper"), Saves.decide(index, site, "Bob", "L"))
    assertEquals(SaveAction.Update("lower"), Saves.decide(index, site, "bob", "L"))
    assertEquals(SaveAction.Create("L"), Saves.decide(index, site, "BOB", "L"))
  }

  @Test fun firstMatchingItemWins() {
    val s = listOf(Site(true, "example.com"))
    val index = listOf(item("first", "me", sites = s), item("second", "me", sites = s))
    assertEquals(SaveAction.Update("first"), Saves.decide(index, site, "me", "L"))
  }

  @Test fun applyCreatesLoginLinkedToRequester() {
    assertEquals(1, Saves.apply(vault, listOf(pending())))
    assertEquals(
      listOf(Entry.Login("Example", "me", "pw-1", listOf(Site(true, "login.example.com")), emptyList(), "", wall)),
      logins(),
    )
    val app = Requester.App(appId, "bank.com")
    assertEquals(1, Saves.apply(vault, listOf(pending(app, "me", "pw-2", label = "Bank"))))
    assertEquals(listOf(AppLink(appId, "bank.com")), logins().first { it.name == "Bank" }.apps)
  }

  @Test fun applyUpdatesTheStoredPassword() {
    val existing = Entry.Login("Mail", "me", "old", listOf(Site(true, "example.com")), emptyList(), "keep me", 1)
    val id = vault.put(null, existing)
    assertEquals(1, Saves.apply(vault, listOf(pending(password = "new"))))
    assertEquals(existing.copy(password = "new", updatedAt = wall), vault.get(id))
    assertEquals(1, logins().size)
  }

  // The site may refuse a password autofill suggested on its change form, after Android already offered to save it.
  @Test fun aSaveOnALoginBeingFixedKeepsItsOldPassword() {
    val id = vault.put(null, Entry.Login("Mail", "me", "made-up-old", listOf(Site(true, "example.com")), emptyList(), "", 1))
    assertEquals(1, Saves.apply(vault, listOf(pending(password = "made-up-new")), setOf(id)))
    assertEquals("made-up-new", (vault.get(id) as Entry.Login).password)
    assertEquals("made-up-old", (vault.get(vault.oldPasswordId(id)!!) as Entry.Login).password)
    // A second try on the same form still leaves the first one, which the site has.
    assertEquals(1, Saves.apply(vault, listOf(pending(password = "made-up-newer")), setOf(id)))
    assertEquals("made-up-newer", (vault.get(id) as Entry.Login).password)
    assertEquals("made-up-old", (vault.get(vault.oldPasswordId(id)!!) as Entry.Login).password)
  }

  @Test fun aSaveKeepsTheOldPasswordOfALoginOnThePhonesStoredList() {
    fun mail(password: String) = Entry.Login("Mail", "me", password, listOf(Site(true, "example.com")), emptyList(), "", 1)
    val id = vault.put(null, mail("made-up-old"))
    val listed = Fixes.seal(vault, FixDay("2031-05-01", listOf(id)))
    assertEquals(1, Fixes.applySaves(vault, listOf(pending(password = "made-up-new")), listed))
    assertEquals("made-up-old", vault.contents().waiting[id]?.old)
    vault.restoreOldPassword(id)
    // Put off, never listed, or a list that can't be read: an update as ever.
    for (list in listOf(Fixes.seal(vault, FixDay("2031-05-01").skip(id)), null, ByteArray(40))) {
      vault.put(id, mail("made-up-old"))
      assertEquals(1, Fixes.applySaves(vault, listOf(pending(password = "made-up-new")), list))
      assertEquals("made-up-new", (vault.get(id) as Entry.Login).password)
      assertTrue(vault.contents().waiting.isEmpty())
    }
  }

  // Signing in with the old password on the way makes Android offer "Update", which would wipe the new one.
  @Test fun signingInWithTheOldPasswordDoesNotWipeTheNewOne() {
    val id = vault.put(null, Entry.Login("Mail", "me", "made-up-old", listOf(Site(true, "example.com")), emptyList(), "", 1))
    vault.replacePassword(id, "made-up-new")
    assertEquals(0, Saves.apply(vault, listOf(pending(password = "made-up-old"))))
    assertEquals("made-up-new", (vault.get(id) as Entry.Login).password)
    vault.acceptNewPassword(id)
    assertEquals(1, Saves.apply(vault, listOf(pending(password = "made-up-old")))) // afterwards it is a password like any other
  }

  // Email-first sites show no username beside the password, so two accounts there are both saved without one.
  @Test fun aSaveWithoutAUsernameNeverOverwritesAnotherPassword() {
    val first = Entry.Login("Shop", "", "made-up-one", listOf(Site(true, "example.com")), emptyList(), "keep me", 1)
    val id = vault.put(null, first)
    for (blank in listOf("", " \t")) {
      vault.deleteAll()
      vault.put(id, first)
      assertEquals(1, Saves.apply(vault, listOf(pending(username = blank, password = "made-up-two"))))
      assertEquals(first.copy(updatedAt = wall), vault.get(id))
      assertEquals(setOf("made-up-one", "made-up-two"), logins().map { it.password }.toSet())
    }
  }

  @Test fun aSaveWithoutAUsernameIsNotRepeatedWhenALoginOfThatSiteHoldsThePassword() {
    val site = listOf(Site(true, "example.com"))
    vault.put(null, Entry.Login("Shop", "", "made-up-one", site, emptyList(), "", 1))
    vault.put(null, Entry.Login("Shop", "", "made-up-two", site, emptyList(), "", 1))
    vault.put(null, Entry.Login("Shop", "me", "made-up-three", site, emptyList(), "", 1))
    for (p in listOf("made-up-one", "made-up-two", "made-up-three")) assertEquals(p, 0, Saves.apply(vault, listOf(pending(username = "", password = p))))
    assertEquals(3, logins().size)
    // Another site's login says nothing about this one.
    vault.put(null, Entry.Login("Other", "", "made-up-four", listOf(Site(true, "other.example")), emptyList(), "", 1))
    assertEquals(1, Saves.apply(vault, listOf(pending(username = "", password = "made-up-four"))))
  }

  // Here nothing is lost: the fix keeps the old password beside the new one.
  @Test fun aLoginWithoutAUsernameOnTodaysListStillTakesItsNewPassword() {
    val id = vault.put(null, Entry.Login("Shop", "", "made-up-old", listOf(Site(true, "example.com")), emptyList(), "", 1))
    assertEquals(1, Saves.apply(vault, listOf(pending(username = "", password = "made-up-new")), setOf(id)))
    assertEquals("made-up-new", (vault.get(id) as Entry.Login).password)
    assertEquals("made-up-old", vault.contents().waiting[id]?.old)
    assertEquals("the old one typed again", 0, Saves.apply(vault, listOf(pending(username = "", password = "made-up-old"))))
    assertEquals("made-up-new", (vault.get(id) as Entry.Login).password)
  }

  // Change forms often show no username. The current password typed there is the proof that names the login, as in the extension.
  @Test fun aChangeFormWithoutAUsernameUpdatesTheOneLoginThatHasTheCurrentPassword() {
    val site = listOf(Site(true, "example.com"))
    val id = vault.put(null, Entry.Login("Shop", "me", "made-up-old", site, emptyList(), "", 1))
    vault.put(null, Entry.Login("Shop", "other", "made-up-other", site, emptyList(), "", 1))
    val change = pending(username = "", password = "made-up-new").copy(current = "made-up-old")
    assertEquals(1, Saves.apply(vault, listOf(change)))
    assertEquals("made-up-new", (vault.get(id) as Entry.Login).password)
    assertEquals(2, logins().size)
    // A current password no login has, or that two have, names none of them.
    assertEquals(1, Saves.apply(vault, listOf(change.copy(password = "made-up-newer", current = "made-up-typo"))))
    assertEquals(3, logins().size)
    vault.put(null, Entry.Login("Shop", "third", "made-up-other", site, emptyList(), "", 1))
    assertEquals(1, Saves.apply(vault, listOf(change.copy(password = "made-up-newest", current = "made-up-other"))))
    assertEquals(setOf("me", "other", "third", ""), logins().map { it.username }.toSet())
    assertEquals(listOf("made-up-other", "made-up-other"), logins().filter { it.username in listOf("other", "third") }.map { it.password })
  }

  @Test fun aHeldSaveKeepsItsCurrentPasswordAndOneFromAnOlderVersionStillOpens() {
    val change = pending().copy(current = "made-up-old")
    assertEquals(listOf(change) to 0, Saves.openAll(sealer, listOf(Saves.seal(sealer, change)!!)))
    assertFalse("made-up-old" in change.toString())
    val older = sealer.seal("""{"requester":{"kind":"web","https":true,"host":"login.example.com"},"label":"Example","username":"me","password":"pw-1","at":1}""".toByteArray())
    assertEquals(listOf(pending()) to 0, Saves.openAll(sealer, listOf(older)))
  }

  // The last check, whatever the form looked like: a shown password can stand where a username would, and a username is shown in lists.
  @Test fun aUsernameThatIsThePasswordItselfIsNeverStored() {
    for (p in listOf(pending(username = "pw-1", password = "pw-1"), pending(username = " pw-2 ", password = "pw-2"), pending(username = "pw-old", password = "pw-3").copy(current = "pw-old"))) {
      assertEquals(1, Saves.apply(vault, listOf(p)))
    }
    assertTrue(logins().all { it.username == "" })
    assertEquals(3, logins().size)
  }

  @Test fun applyDoesNotDuplicateIdenticalSave() {
    assertEquals(1, Saves.apply(vault, listOf(pending(), pending())))
    assertEquals(0, Saves.apply(vault, listOf(pending())))
    assertEquals(1, logins().size)
  }

  @Test fun applyDoesNotRewriteAnUnchangedPassword() {
    val id = vault.put(null, Entry.Login("Mail", "me", "same", listOf(Site(true, "example.com")), emptyList(), "", 1))
    val writes = store.putAllCalls
    wall += 1000
    assertEquals(0, Saves.apply(vault, listOf(pending(password = "same"))))
    assertEquals(writes, store.putAllCalls)
    assertEquals(1_700_000_000_000L, vault.get(id)!!.updatedAt)
  }

  @Test fun applyAppliesOlderSavesFirstSoTheNewestWins() {
    assertEquals(2, Saves.apply(vault, listOf(pending(password = "newer", at = 20), pending(password = "older", at = 10))))
    assertEquals(listOf("newer"), logins().map { it.password })
  }

  @Test fun linkFromNonBrowserIsScopedToReportedDomain() {
    val base = Entry.Login("Bank", "me", "pw", emptyList(), emptyList(), "", 1)
    val linked = Saves.link(base, Requester.App(appId, "bank.com"))
    assertEquals(listOf(AppLink(appId, "bank.com")), linked.apps)
    assertTrue(Matching.matches(linked, Requester.App(appId, "bank.com")))
    assertFalse(Matching.matches(linked, Requester.App(appId, "evil.com")))
    assertFalse(Matching.matches(linked, Requester.App(appId, null)))
  }

  @Test fun linkNeverGivesAPackageASecondCertificate() {
    val saved = Entry.Login("Bank", "me", "pw", emptyList(), listOf(AppLink(appId, null)), "", 1)
    val otherCert = AppId("com.bank", "d".repeat(64))
    assertEquals(saved, Saves.link(saved, Requester.App(otherCert, null)))
    assertEquals(saved, Saves.link(saved, Requester.App(otherCert, "bank.com")))
    val otherPackage = Saves.link(saved, Requester.App(AppId("com.other", "d".repeat(64)), null))
    assertEquals(listOf(AppLink(appId, null), AppLink(AppId("com.other", "d".repeat(64)), null)), otherPackage.apps)
  }

  @Test fun linkNeverAddsHttpBesideHttpsForTheSameDomain() {
    val saved = Entry.Login("Mail", "me", "pw", listOf(Site(true, "example.com")), emptyList(), "", 1)
    assertEquals(saved, Saves.link(saved, Requester.Web(Site(false, "example.com"))))
    assertEquals(saved, Saves.link(saved, Requester.Web(Site(false, "login.example.com:8080"))))
    assertEquals(listOf(Site(true, "example.com"), Site(false, "other.com")), Saves.link(saved, Requester.Web(Site(false, "other.com"))).sites)
  }

  @Test fun httpSaveNeverUpdatesAnHttpsOnlyLogin() {
    val https = Entry.Login("Mail", "me", "orig", listOf(Site(true, "example.com")), emptyList(), "", 1)
    val id = vault.put(null, https)
    val http = Requester.Web(Site(false, "example.com"))
    assertEquals(SaveAction.Create("Example"), Saves.decide(MatchIndex.build(vault.all()), http, "me", "Example"))
    assertEquals(1, Saves.apply(vault, listOf(pending(http, "me", "other"))))
    assertEquals("orig", (vault.get(id) as Entry.Login).password)
    assertEquals(2, logins().size)
    val created = logins().first { it.password == "other" }
    assertEquals(listOf(Site(false, "example.com")), created.sites)
  }

  @Test fun linkAddsASiteAndNeverDuplicates() {
    val base = Entry.Login("Example", "me", "pw", emptyList(), emptyList(), "", 1)
    val linked = Saves.link(base, site)
    assertEquals(listOf(Site(true, "login.example.com")), linked.sites)
    assertEquals(linked, Saves.link(linked, site))
    assertEquals(linked, Saves.link(linked, Requester.Web(Site(true, "www.example.com"))))
  }

  @Test fun saveFromNonBrowserPageDoesNotUpdateOtherSitesLogin() {
    val index = listOf(item("x", "u", apps = listOf(AppLink(appId, "bank.com"))))
    assertEquals(SaveAction.Update("x"), Saves.decide(index, Requester.App(appId, "bank.com"), "u", "L"))
    assertEquals(SaveAction.Create("L"), Saves.decide(index, Requester.App(appId, "evil.com"), "u", "L"))
    assertEquals(SaveAction.Create("L"), Saves.decide(index, Requester.App(appId, null), "u", "L"))
  }

  @Test fun pendingSaveSealFailureIsReported() {
    assertNull(Saves.seal(throwingSealer, pending()))
    assertNotNull(Saves.seal(sealer, pending()))
  }

  @Test fun pendingSavesRoundTripThroughTheSealer() {
    val saves = listOf(pending(), pending(Requester.App(appId, null), "u\u00e9", "p\"w\n", 5, "Bank"), pending(Requester.App(appId, "bank.com")))
    val (opened, lost) = Saves.openAll(sealer, saves.map { Saves.seal(sealer, it)!! })
    assertEquals(saves, opened)
    assertEquals(0, lost)
  }

  @Test fun unopenablePendingSavesAreCounted() {
    val good = Saves.seal(sealer, pending())!!
    val (opened, lost) = Saves.openAll(sealer, listOf(good, byteArrayOf(9, 9, 9)))
    assertEquals(listOf(pending()), opened)
    assertEquals(1, lost)
  }

  @Test fun openAllNeverThrowsOnHostileOrUnreadableBlobs() {
    fun sealed(json: String) = sealer.seal(json.toByteArray(Charsets.UTF_8))
    val blobs = listOf(
      sealed("{}"),
      sealed("""{"requester":{"kind":"app","pkg":"p","certSha256":"short","domain":null},"label":"l","username":"u","password":"p","at":1}"""),
      sealed("""{"requester":{"kind":"mystery"},"label":"l","username":"u","password":"p","at":1}"""),
      sealed("[".repeat(200_000) + "]".repeat(200_000)),
      ByteArray(0),
    )
    assertEquals(Pair(emptyList<PendingSave>(), blobs.size), Saves.openAll(sealer, blobs))
    assertEquals(Pair(emptyList<PendingSave>(), 2), Saves.openAll(throwingSealer, listOf(byteArrayOf(1), byteArrayOf(2))))
  }

  @Test fun pendingSaveNeverPrintsItsPassword() {
    assertFalse(pending(password = "hunter2-unique").toString().contains("hunter2-unique"))
    assertTrue(pending().toString().contains("password=***"))
  }
}
