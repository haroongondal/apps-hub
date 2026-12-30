package expo.modules.strongroomvault.core

import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

/** A suggestion is kept the moment it is taken: Android offers no save when a page holds only what we filled, and the site would have the only copy. */
class SignUpsTest {
  private val fast = KdfParams(1024, 1, 1)
  private val site = Requester.Web(Site(true, "www.shop.example"))
  private val sites = listOf(Site(true, "shop.example"))
  private var wall = 1_700_000_000_000L
  private val vault = Vault(MemoryRecordStore(), { wall }, { 0L })

  @Before fun setUp() {
    KdfParams.testFloor = fast
    vault.setUp("correct horse battery staple".toCharArray(), ByteArray(20) { (it + 1).toByte() }, fast)
  }

  @After fun clear() {
    KdfParams.testFloor = null
  }

  private fun taken(at: Long = 1) = SignUps.take(site, "shop.example", 20, at)

  private fun saved(username: String, password: String, at: Long = 2) = PendingSave(site, "shop.example", username, password, at)

  private fun logins() = vault.all().values.filterIsInstance<Entry.Login>()

  // A made password never reaches a failure message.
  private fun assertHas(password: String, e: Entry?) = assertTrue("another password", (e as Entry.Login).password == password)

  private fun subtitles() = vault.rows().map { it.subtitle }

  @Test fun aTakenSuggestionIsKeptAtOnceAndShownAsNotFinished() {
    val t = taken()
    assertEquals(20, t.password.length)
    assertTrue("each its own", t.password != taken().password)
    assertEquals(1, Saves.apply(vault, listOf(t)))
    val login = logins().single()
    assertHas(t.password, login)
    assertEquals(listOf(Site(true, "www.shop.example")), login.sites)
    assertTrue(SignUps.unfinished(login))
    assertEquals(listOf("Not finished yet"), subtitles())
  }

  // The held file is applied again when an unlock was cut short.
  @Test fun keepingItTwiceKeepsItOnce() {
    val t = taken()
    assertEquals(1, Saves.apply(vault, listOf(t, t)))
    assertEquals(0, Saves.apply(vault, listOf(t)))
    assertEquals(1, logins().size)
  }

  @Test fun theSaveAfterTheSignUpFinishesTheSameLogin() {
    val t = taken()
    assertEquals(2, Saves.apply(vault, listOf(saved("sam@shop.example", t.password), t)))
    val login = logins().single()
    assertEquals("sam@shop.example", login.username)
    assertHas(t.password, login)
    assertEquals("", login.note)
    assertEquals(listOf("sam@shop.example"), subtitles())
  }

  // The account was there already, or this was a change form: its login takes the password, and the one kept at the tap has nothing left to keep.
  @Test fun theSaveForALoginThatIsThereAlreadyLeavesOneLogin() {
    val id = vault.put(null, Entry.Login("Shop", "sam", "made-up-old", sites, emptyList(), "mine", 1))
    val named = taken()
    Saves.apply(vault, listOf(named))
    assertEquals(1, Saves.apply(vault, listOf(saved("sam", named.password))))
    assertHas(named.password, vault.get(id))
    val unnamed = taken()
    Saves.apply(vault, listOf(unnamed))
    assertEquals(1, Saves.apply(vault, listOf(saved("", unnamed.password).copy(current = named.password))))
    assertEquals(listOf("sam" to "mine"), logins().map { it.username to it.note })
    assertHas(unnamed.password, vault.get(id))
  }

  // It is the only copy of what the site may have, so another password, another site or a tap on a second suggestion never touches it.
  @Test fun anUnfinishedOneIsNeverOverwrittenOrDropped() {
    val first = taken()
    Saves.apply(vault, listOf(first))
    Saves.apply(vault, listOf(taken(2)))
    Saves.apply(vault, listOf(saved("sam", "made-up-typed"), saved("", "made-up-other")))
    Saves.apply(vault, listOf(PendingSave(Requester.Web(Site(true, "other.example")), "other.example", "sam", first.password, 3)))
    assertEquals(5, logins().size)
    assertEquals(2, logins().count(SignUps::unfinished))
    assertTrue(logins().any { it.password == first.password && SignUps.unfinished(it) })
  }

  // It goes only while it holds nothing but what we put there.
  @Test fun anUnfinishedOneThePersonAddedToIsKept() {
    vault.put(null, Entry.Login("Shop", "sam", "made-up-old", sites, emptyList(), "", 1))
    val totp = "otpauth://totp/Shop:sam?secret=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA&issuer=Shop"
    for (added in listOf<(Entry.Login) -> Entry.Login>({ it.copy(note = it.note + "\nbackup words inside") }, { it.copy(totp = totp) })) {
      val t = taken()
      Saves.apply(vault, listOf(t))
      val (id, login) = vault.all().entries.first { (_, e) -> e is Entry.Login && SignUps.unfinished(e) }.let { it.key to it.value as Entry.Login }
      vault.put(id, added(login))
      Saves.apply(vault, listOf(saved("sam", t.password)))
      assertHas(t.password, vault.get(id))
      vault.delete(id)
    }
  }

  // One that was saved without a username, before or without a suggestion, takes its name the same way; its note is the person's own.
  @Test fun aLoginSavedWithoutAUsernameTakesItFromTheNextSaveOfTheSamePassword() {
    val id = vault.put(null, Entry.Login("Shop", "", "made-up-1", sites, emptyList(), "mine", 1))
    assertEquals(1, Saves.apply(vault, listOf(saved("sam", "made-up-1"))))
    assertEquals(Entry.Login("Shop", "sam", "made-up-1", sites, emptyList(), "mine", wall), vault.get(id))
  }

  @Test fun aSuggestionTakenOnALoginBeingFixedDoesNotReplaceItsPassword() {
    val id = vault.put(null, Entry.Login("Shop", "", "made-up-old", sites, emptyList(), "", 1))
    Saves.apply(vault, listOf(taken()), setOf(id))
    assertEquals("made-up-old", (vault.get(id) as Entry.Login).password)
    assertEquals(2, logins().size)
  }

  @Test fun addingAUsernameByHandFinishesIt() {
    val login = Entry.Login("Shop", "", "made-up-1", sites, emptyList(), SignUps.NOTE + "gift card inside", 1)
    assertTrue(SignUps.unfinished(login))
    assertEquals(login, SignUps.settled(login))
    val named = SignUps.settled(login.copy(username = "sam"))
    assertEquals("gift card inside", named.note)
    assertFalse(SignUps.unfinished(named))
    assertFalse("a login that only lacks a username", SignUps.unfinished(login.copy(note = "")))
  }

  @Test fun theHeldFileRemembersThatItIsNotFinished() {
    val sealer = object : Sealer {
      override fun seal(plain: ByteArray) = plain.copyOf()

      override fun open(sealed: ByteArray) = sealed.copyOf()
    }
    val t = taken()
    assertEquals(listOf(t) to 0, Saves.openAll(sealer, listOf(Saves.seal(sealer, t)!!)))
    assertFalse(t.password in t.toString())
  }

  @Test fun theLengthTheBoxesAllowIsKept() {
    assertEquals(12, SignUps.take(site, "l", 12, 1).password.length)
    assertNull(taken().current)
  }
}
