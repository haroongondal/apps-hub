package expo.modules.strongroomvault.core

import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

/** The guided fix: at every step, and after a stop at any step, the old password is still in the vault until the person says the site took the new one. */
class ReplacePasswordTest {
  private val fast = KdfParams(1024, 1, 1)
  private val master = "correct horse battery staple".toCharArray()
  private val old = "made-up-old-1"
  private val new = "Made-Up-New-Pw-29x"
  private var wall = 1_700_000_000_000L
  private var elapsed = 0L
  private val store = MemoryRecordStore()
  private val totp = "otpauth://totp/Example:sam?secret=JBSWY3DPEHPK3PXP&issuer=Example"
  private val login = Entry.Login("Example", "sam", old, listOf(Site(true, "example.org")), emptyList(), "a note", 1, totp)

  @Before fun lowerKdfFloor() {
    KdfParams.testFloor = fast
  }

  @After fun clearKdfFloor() {
    KdfParams.testFloor = null
  }

  private fun open(s: RecordStore = store) = Vault(s, { wall }, { elapsed })

  private fun fresh(s: RecordStore = store) = open(s).also { it.setUp(master, ByteArray(20) { 7 }, fast) }

  private fun Vault.oldId(id: String) = OldPassword.ids(keyCopy()!!)(id)

  private fun Vault.password(id: String?) = (get(id!!) as Entry.Login).password

  private fun refused(why: String, block: () -> Unit) = assertEquals(why, assertThrows(IllegalStateException::class.java) { block() }.message)

  @Test fun theOldPasswordIsKeptInTheSameWriteAsTheNewOne() {
    val v = fresh()
    val id = v.put(null, login)
    val writes = store.putAllCalls
    v.replacePassword(id, new)
    assertEquals(writes + 1, store.putAllCalls)
    assertEquals(login.copy(password = new), (v.get(id) as Entry.Login).copy(updatedAt = 1))
    val kept = v.get(v.oldPasswordId(id)!!) as Entry.Login
    assertEquals(old, kept.password)
    assertEquals("sam", kept.username)
    assertEquals("Example (old password)", kept.name)
    // No site and no app: autofill must never offer the old password by itself.
    assertTrue(kept.sites.isEmpty() && kept.apps.isEmpty())
    assertNull(kept.totp)
  }

  @Test fun theKeptPasswordSyncsLikeAnyRecord() {
    val v = fresh()
    val id = v.put(null, login)
    v.replacePassword(id, new)
    assertTrue(SyncWire.ID.matches(v.oldPasswordId(id)!!))
    assertTrue(v.oldPasswordId(id)!! in store.dirty)
  }

  @Test fun aWriteThatFailsLeavesTheOldPasswordInUse() {
    var full = false
    val failing = object : RecordStore by store {
      override fun putAll(records: Map<String, ByteArray>) = if (full) throw IllegalStateException("disk full") else store.putAll(records)
    }
    val v = fresh(failing)
    val id = v.put(null, login)
    full = true
    refused("disk full") { v.replacePassword(id, new) }
    assertEquals(old, v.password(id))
    assertNull(v.oldPasswordId(id))
  }

  @Test fun aStopHalfWayLosesNothing() {
    val v = fresh()
    val id = v.put(null, login)
    v.replacePassword(id, new)
    v.lock()
    val later = open().also { assertTrue(it.unlock(master)) }
    assertEquals(new, later.password(id))
    assertEquals(old, later.password(later.oldPasswordId(id)))
  }

  @Test fun aSecondNewPasswordIsRefusedWhileOneWaits() {
    val v = fresh()
    val id = v.put(null, login)
    v.replacePassword(id, new)
    refused("new password waiting") { v.replacePassword(id, "Another-Made-Up-77q") }
    assertEquals(new, v.password(id))
    assertEquals(old, v.password(v.oldPasswordId(id)))
  }

  @Test fun aRecordThisVersionCannotReadIsNotOverwritten() {
    val v = fresh()
    val id = v.put(null, login)
    val unreadable = ByteArray(40) { 3 }
    store.putAll(mapOf(v.oldId(id) to unreadable))
    refused("new password waiting") { v.replacePassword(id, new) }
    assertTrue(store.records[v.oldId(id)]!!.contentEquals(unreadable))
    assertEquals(old, v.password(id))
  }

  @Test fun anEditOrAnotherDevicesCopyOfTheLoginLeavesTheOldPassword() {
    val v = fresh()
    val id = v.put(null, login)
    v.replacePassword(id, new)
    // An older build, or the browser, writes the login back with only the fields it knows.
    v.put(id, login.copy(password = "typed-somewhere-else-5"))
    assertEquals(old, v.password(v.oldPasswordId(id)))
    v.delete(id)
    assertEquals(old, v.password(v.oldId(id)))
  }

  @Test fun withItsLoginGoneTheKeptPasswordIsAnOrdinaryLogin() {
    val v = fresh()
    val id = v.put(null, login)
    v.replacePassword(id, new)
    val oldId = v.oldId(id)
    assertTrue(v.contents().isKept(oldId) && oldId !in v.contents().offered)
    v.delete(id)
    assertTrue(!v.contents().isKept(oldId) && oldId in v.contents().offered)
  }

  // Entries sharing a stamp are one import, and "Delete this import" would delete the new and the old password together.
  @Test fun theTwoPasswordsAreNotMistakenForAnImport() {
    val v = fresh()
    val id = v.put(null, login)
    wall += 10
    v.replacePassword(id, new)
    assertNotNull(v.oldPasswordId(id))
    assertEquals(emptyList<Pair<Long, Int>>(), v.imports(emptySet()))
  }

  @Test fun acceptingDeletesOnlyTheOldPassword() {
    val v = fresh()
    val id = v.put(null, login)
    v.replacePassword(id, new)
    v.acceptNewPassword(id)
    assertNull(v.oldPasswordId(id))
    assertEquals(listOf(id), v.all().keys.toList())
    assertEquals(new, v.password(id))
    v.replacePassword(id, "Another-Made-Up-77q") // and the login can be fixed again later
    assertEquals(new, v.password(v.oldPasswordId(id)))
  }

  @Test fun acceptingIsRefusedWhenTheLoginIsGone() {
    val v = fresh()
    val id = v.put(null, login)
    v.replacePassword(id, new)
    v.delete(id) // on another device, say: the old password is then the only one left
    refused("login gone") { v.acceptNewPassword(id) }
    assertEquals(old, v.password(v.oldId(id)))
  }

  @Test fun goingBackPutsTheOldPasswordInTheLogin() {
    val v = fresh()
    val id = v.put(null, login)
    v.replacePassword(id, new)
    val writes = store.putAllCalls
    v.restoreOldPassword(id)
    assertEquals(writes + 1, store.putAllCalls)
    assertEquals(login, (v.get(id) as Entry.Login).copy(updatedAt = 1))
    assertNull(v.oldPasswordId(id))
    refused("old password gone") { v.restoreOldPassword(id) }
    assertEquals(old, v.password(id))
  }

  private fun Vault.waiting(id: String) = contents().waiting[id]

  private val other = "typed-somewhere-else-5"

  @Test fun theNewPasswordIsKeptOnThisPhoneOnly() {
    val v = fresh()
    val id = v.put(null, login)
    val before = store.records.keys.toSet()
    v.replacePassword(id, new)
    assertEquals(new, v.waiting(id)?.made)
    assertEquals(Holds.NEW, v.waiting(id)?.holds)
    val local = (store.records.keys - before - v.oldId(id)).single()
    assertFalse("it never syncs", SyncWire.ID.matches(local))
    assertEquals(setOf(id, v.oldId(id)), v.all().keys)
    assertNull(v.get(local))
    assertThrows(IllegalArgumentException::class.java) { v.put(local, login) }
    assertThrows(IllegalArgumentException::class.java) { v.delete(local) }
  }

  private val day = 24 * 60 * 60_000L

  private fun Vault.copyOf(id: String) = VaultFormat.openEntry(keyCopy()!!, "new-password/$id", store.records.getValue("new-password/$id"))

  private fun accepted(v: Vault) = v.put(null, login).also {
    v.replacePassword(it, new)
    v.acceptNewPassword(it, Holds.NEW)
    v.forgetFinished()
    assertNull(v.waiting(it))
  }

  @Test fun anOldPasswordPutBackAfterAcceptIsNoticedForThirtyDays() {
    val v = fresh()
    val id = accepted(v)
    wall += 3 * day
    v.forgetFinished()
    v.put(id, login) // a stale edit from another device
    assertEquals(new, v.waiting(id)?.made)
    assertEquals(Holds.OTHER, v.waiting(id)?.holds)
    assertTrue(v.waiting(id)!!.accepted)
    // Not dropped while it may be the only one left.
    wall += 60 * day
    v.forgetFinished()
    v.putNewPasswordBack(id)
    assertEquals(new, v.password(id))
    assertEquals("what it replaced is kept until the site is known to take the new one", old, v.waiting(id)?.old)
    assertFalse(v.waiting(id)!!.accepted)
  }

  @Test fun thirtyDaysAfterAcceptTheCopyIsGone() {
    val v = fresh()
    val id = accepted(v)
    wall += 30 * day - 1
    v.forgetFinished()
    assertEquals(new, (v.copyOf(id) as Entry.Login).password)
    wall += 1 * day
    v.forgetFinished()
    assertTrue("nothing readable stays behind", v.copyOf(id) is Entry.Deleted)
    v.put(id, login)
    assertNull(v.waiting(id))
  }

  @Test fun aChangeThePersonMadeForgetsTheCopyAtOnce() {
    val v = fresh()
    val id = accepted(v)
    wall += 3 * day
    v.put(id, login.copy(password = other))
    refused("login changed") { v.acceptNewPassword(id, Holds.NEW) }
    v.acceptNewPassword(id, Holds.OTHER)
    assertNull(v.waiting(id))
    assertEquals(other, v.password(id))
    assertTrue(v.copyOf(id) is Entry.Deleted)
    v.replacePassword(id, new)
    assertEquals(other, v.waiting(id)?.old)
  }

  // During a fix "the site accepted it" is about the password the login holds, so that is the one kept.
  @Test fun acceptingAnotherPasswordKeepsThatOne() {
    val v = fresh()
    val id = v.put(null, login)
    v.replacePassword(id, new)
    v.put(id, login.copy(password = other))
    v.acceptNewPassword(id, Holds.OTHER)
    assertEquals(other, (v.copyOf(id) as Entry.Login).password)
    v.put(id, login)
    assertEquals(other, v.waiting(id)?.made)
  }

  @Test fun aClockSetBackOrForwardNeitherLosesTheCopyNorKeepsItForYears() {
    val v = fresh()
    wall += 400 * day // the clock was a year ahead when it was accepted
    val id = accepted(v)
    wall -= 400 * day
    v.forgetFinished()
    v.put(id, login)
    assertEquals(new, v.waiting(id)?.made)
    v.put(id, login.copy(password = new))
    wall += 29 * day
    v.forgetFinished()
    assertEquals(new, (v.copyOf(id) as Entry.Login).password)
    wall += 1 * day
    v.forgetFinished()
    assertTrue("thirty days after the clock was put right", v.copyOf(id) is Entry.Deleted)

    val second = accepted(v)
    v.put(second, login)
    wall += 1000 * day // jumps ahead while the login has lost it
    v.forgetFinished()
    assertEquals(new, v.waiting(second)?.made)
  }

  // An older Chrome: the owner signs in with the old password there and takes its Update, or edits the login before it has synced.
  @Test fun theOldPasswordPutBackElsewhereIsNoticedAndTheNewOneIsStillHere() {
    val v = fresh()
    val id = v.put(null, login)
    v.replacePassword(id, new)
    v.put(id, login)
    assertEquals(Holds.OLD, v.waiting(id)?.holds)
    for (shown in Holds.entries) refused("old password back") { v.acceptNewPassword(id, shown) }
    assertEquals(old, v.password(v.oldPasswordId(id)))
    v.putNewPasswordBack(id)
    assertEquals(new, v.password(id))
    assertEquals(old, v.password(v.oldPasswordId(id)))
    assertEquals(Holds.NEW, v.waiting(id)?.holds)
    v.acceptNewPassword(id, Holds.NEW)
    assertEquals(new, v.password(id))
  }

  @Test fun anotherPasswordInTheLoginIsNeverTakenForTheNewOne() {
    val v = fresh()
    val id = v.put(null, login)
    v.replacePassword(id, new)
    v.put(id, login.copy(password = other))
    assertEquals(Holds.OTHER, v.waiting(id)?.holds)
    refused("login changed") { v.acceptNewPassword(id, Holds.NEW) } // the screen still showed the new one
    assertEquals(new, v.waiting(id)?.made)
    v.acceptNewPassword(id, Holds.OTHER)
    assertEquals(other, v.password(id))
    assertNull(v.waiting(id))
  }

  @Test fun withTheKeptOldPasswordDeletedElsewhereTheNewOneCanStillBePutBack() {
    val v = fresh()
    val id = v.put(null, login)
    v.replacePassword(id, new)
    v.delete(v.oldId(id))
    assertNull("the login holds the new one, so that finished it", v.waiting(id))
    v.put(id, login)
    assertEquals(Holds.OTHER, v.waiting(id)?.holds)
    v.putNewPasswordBack(id)
    assertEquals(new, v.password(id))
    assertEquals("what it replaced is kept", old, v.password(v.oldPasswordId(id)))
  }

  @Test fun aFixFinishedByDeletingTheOldPasswordIsForgottenAfterThirtyDaysToo() {
    val v = fresh()
    val id = v.put(null, login)
    v.replacePassword(id, new)
    v.forgetFinished()
    assertEquals("still waiting, so nothing is forgotten", new, v.waiting(id)?.made)
    v.put(id, login)
    v.delete(v.oldId(id))
    v.forgetFinished()
    assertEquals("the login lost it, so this phone's copy is the only one", new, v.waiting(id)?.made)
    v.putNewPasswordBack(id)
    v.delete(v.oldId(id))
    v.forgetFinished()
    assertEquals(new, (v.copyOf(id) as Entry.Login).password)
    wall += 30 * day
    v.forgetFinished()
    v.put(id, login.copy(password = other)) // an ordinary change
    assertNull(v.waiting(id))
    val writes = store.putAllCalls
    v.forgetFinished()
    assertEquals(writes, store.putAllCalls)
  }

  @Test fun aFixMadeOnAnotherPhoneIsSafeWithoutItsNewPasswordHere() {
    val v = fresh()
    val id = v.put(null, login)
    v.replacePassword(id, new)
    store.records.keys.removeAll { it != KEY_CHECK_ID && !SyncWire.ID.matches(it) }
    assertEquals(Holds.NEW, v.waiting(id)?.holds)
    v.put(id, login)
    assertEquals(Holds.OLD, v.waiting(id)?.holds)
    refused("old password back") { v.acceptNewPassword(id, Holds.NEW) }
    refused("new password gone") { v.putNewPasswordBack(id) }
    v.restoreOldPassword(id)
    assertEquals(old, v.password(id))
    assertNull(v.waiting(id))
  }

  // One write makes all three records; this is what each one missing would mean, as when another device has pulled only some of them.
  @Test fun aSetThatIsOnlyHalfThereLosesNothing() {
    val v = fresh()
    val id = v.put(null, login)
    val before = store.records.toMap()
    v.replacePassword(id, new)
    val after = store.records.toMap()
    val local = (after.keys - before.keys - v.oldId(id)).single()
    fun without(record: String) = store.records.run { clear(); putAll(after - record); before[record]?.let { put(record, it) } }

    without(id) // the login still has the old password
    assertEquals(Holds.OLD, v.waiting(id)?.holds)
    refused("old password back") { v.acceptNewPassword(id, Holds.NEW) }
    v.putNewPasswordBack(id)
    assertEquals(listOf(new, old), listOf(v.password(id), v.password(v.oldPasswordId(id))))

    without(v.oldId(id)) // the old one hasn't arrived: nothing waits, and nothing here can delete it
    assertNull(v.waiting(id))
    assertEquals(new, v.password(id))
    store.records[v.oldId(id)] = after.getValue(v.oldId(id))
    assertEquals(old, v.waiting(id)?.old)

    without(local)
    assertEquals(listOf(new, old), listOf(v.password(id), v.waiting(id)?.old))
    v.acceptNewPassword(id, Holds.NEW)
    assertEquals(new, v.password(id))
  }

  // The file isn't encrypted, so the copy isn't written into it; the export says that it is missing.
  @Test fun anExportKnowsWhichNewPasswordsItLacks() {
    val v = fresh()
    val id = v.put(null, login)
    v.replacePassword(id, new)
    assertEquals(0, v.contents().lostNewPasswords)
    v.put(id, login)
    assertEquals(1, v.contents().lostNewPasswords)
    assertFalse(new in CsvExport.csv(v.contents().entries.values))
    store.records.remove("new-password/$id") // made on another phone, so this one has nothing to say
    assertEquals(0, v.contents().lostNewPasswords)
  }

  @Test fun aBackupCarriesBothPasswords() {
    val v = fresh()
    val id = v.put(null, login)
    v.replacePassword(id, new)
    v.put(id, login)
    val key = v.keyCopy()!!
    val b = BackupFormat.decode(v.backup())
    val phone = open(MemoryRecordStore()).also { it.installRestored(b.headerJson, b.records, key.copyOf()) }
    assertEquals(new, phone.waiting(id)?.made)
    assertEquals(old, phone.waiting(id)?.old)
  }

  @Test fun deletingTheLoginOrEverythingTakesTheNewPasswordWithIt() {
    fun readable(v: Vault) = store.records.any { (rid, sealed) -> (VaultFormat.openEntry(v.keyCopy()!!, rid, sealed) as? Entry.Login)?.password == new }
    val v = fresh()
    val id = v.put(null, login)
    v.replacePassword(id, new)
    assertTrue(readable(v))
    v.delete(id)
    assertFalse(readable(v))
    val again = v.put(null, login)
    v.replacePassword(again, new)
    assertEquals(3, v.deleteAll()) // the login, its old password, and the one the first round kept
    assertFalse(readable(v))
  }

  @Test fun aLoginDeletedElsewhereInTheMiddleOfAFixLeavesItsNewPasswordInTheVault() {
    val v = fresh()
    val ids = List(2) { v.put(null, login) }
    for (id in ids) v.replacePassword(id, new)
    for (id in ids) store.records[id] = VaultFormat.sealEntry(v.keyCopy()!!, id, Entry.Deleted(wall)) // as a sync writes it
    assertEquals("an import deleted before the tidying takes nothing with it", 0, v.deleteImport(12345))
    wall += 10
    v.forgetFinished()
    val saved = v.all().values.filterIsInstance<Entry.Login>().filter { it.password == new }
    assertEquals(listOf("Example (new password)", "Example (new password)"), saved.map { it.name })
    assertEquals(listOf("sam", "sam"), saved.map { it.username })
    assertEquals("their old passwords are still there", 2, v.all().values.count { (it as? Entry.Login)?.password == old })
    assertEquals(emptyList<Pair<Long, Int>>(), v.imports(emptySet()).filter { (at, _) -> saved.any { it.updatedAt == at } })
    v.forgetFinished()
    assertEquals("once only", 4, v.all().size)
  }

  // "Delete all passwords" on another phone, say: nothing of it comes back.
  @Test fun aLoginDeletedElsewhereTogetherWithItsOldPasswordStaysDeleted() {
    val v = fresh()
    val id = v.put(null, login)
    v.replacePassword(id, new)
    for (gone in listOf(id, v.oldId(id))) store.records[gone] = VaultFormat.sealEntry(v.keyCopy()!!, gone, Entry.Deleted(wall))
    v.forgetFinished()
    assertTrue(v.all().isEmpty())
    wall += 30 * day
    v.forgetFinished()
    assertTrue(v.copyOf(id) is Entry.Deleted)
  }

  @Test fun puttingTheNewPasswordBackNeverLooksLikeAnImport() {
    var tick = wall
    val v = Vault(store, { tick++ }, { elapsed }).also { it.setUp(master, ByteArray(20) { 7 }, fast) }
    val id = v.put(null, login)
    v.replacePassword(id, new)
    v.delete(v.oldId(id))
    v.put(id, login)
    v.putNewPasswordBack(id)
    assertNotNull(v.oldPasswordId(id))
    assertEquals(emptyList<Pair<Long, Int>>(), v.imports(emptySet()))
  }

  // A computer with a fast clock can have stamped the login in the future; the new password must still be the later edit.
  @Test fun theNewPasswordIsTheLaterEdit() {
    val v = fresh()
    val id = v.put(null, login)
    val ahead = v.get(id)!!.updatedAt
    wall -= 60_000
    v.replacePassword(id, new)
    assertTrue(v.get(id)!!.updatedAt > ahead)
  }

  @Test fun aLockedVaultRefusesEveryStep() {
    val v = fresh()
    val id = v.put(null, login)
    v.replacePassword(id, new)
    val sealed = v.sealLocal("fixes", "text")
    v.lock()
    for (step in listOf<() -> Unit>({ v.replacePassword(id, new) }, { v.acceptNewPassword(id) }, { v.restoreOldPassword(id) }, { v.putNewPasswordBack(id) }, { v.contents() }, { v.oldPasswordId(id) }, { v.sealLocal("fixes", "x") }, { v.openLocal("fixes", sealed) })) {
      refused("locked", step)
    }
  }

  @Test fun localStateIsSealedUnderTheVaultKey() {
    val v = fresh()
    val sealed = v.sealLocal("fixes", "which logins are weak")
    assertFalse(String(sealed, Charsets.ISO_8859_1).contains("weak"))
    assertEquals("which logins are weak", v.openLocal("fixes", sealed))
    assertNull(v.openLocal("other", sealed))
    assertNull(fresh(MemoryRecordStore()).openLocal("fixes", sealed))
  }
}
