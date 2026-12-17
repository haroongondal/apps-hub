package expo.modules.strongroomvault.core

import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

// The session and vault glue around RecoveryCheck; needs the real crypto (BouncyCastle), so it runs in the module's Gradle tests.
class SyncSessionRecoveryCheckTest {
  private val fast = KdfParams(1024, 1, 1)
  private val password = "correct horse battery staple".toCharArray()
  private val recoveryKey = ByteArray(20) { (it + 1).toByte() }
  private val w = FakeWorker()

  @Before fun lowerKdfFloor() {
    KdfParams.testFloor = fast
  }

  @After fun clearKdfFloor() {
    KdfParams.testFloor = null
  }

  private fun card(name: String) = Entry.Card(name, "Sam", "4111111111111111", 1, 2030, "123", "", 0)

  private fun syncedPhone(): TestPhone {
    val p = TestPhone(w.t)
    p.vault.setUp(password, recoveryKey, fast)
    p.vault.put(null, testLogin("Bank"))
    p.vault.put(null, testLogin("Mail"))
    p.vault.put(null, card("Visa"))
    p.vault.put(null, Entry.Note("Wifi", "secret text", 0))
    p.session.enable(SETUP_TOKEN, password, recoveryKey)!!
    return p
  }

  private fun refused(message: String, block: () -> Unit) =
    assertEquals(message, assertThrows(IllegalStateException::class.java) { block() }.message)

  @Test fun theServerCopyOpensWithThisPhonesKeyAndNothingChanges() {
    val p = syncedPhone()
    p.vault.put(null, testLogin("Not synced yet"))
    val writes = p.store.writes
    val state = p.settings.state
    val meta = p.store.meta
    val rows = LinkedHashMap(w.rows)
    val calls = w.calls.size

    val copy = p.session.checkServerCopy()

    assertEquals(ServerCopy(EntryCounts(logins = 2, cards = 1, notes = 1), opened = 4, unreadable = 0, sameHeader = true), copy)
    assertEquals(EntryCounts(logins = 3, cards = 1, notes = 1), EntryCounts.of(p.vault.all().values))
    assertEquals(listOf("pull 0 read"), w.calls.drop(calls)) // the read token, one GET, no push
    assertEquals(writes, p.store.writes)
    assertEquals(state, p.settings.state)
    assertEquals(meta, p.store.meta)
    assertEquals(rows, w.rows)
    assertTrue(p.store.staged().isEmpty())
  }

  @Test fun aDeletedEntryOpensButIsNotCountedAndAForeignRowIsUnreadable() {
    val p = syncedPhone()
    val gone = p.vault.rows().first { it.name == "Mail" }.id
    p.vault.delete(gone)
    p.session.sync()
    val otherKey = ByteArray(32) { 7 }
    val foreign = "0000aaaa-0000-4000-8000-000000000001"
    w.rows[foreign] = WireRecord(foreign, ++w.latestRev, SyncWire.toBase64(VaultFormat.sealEntry(otherKey, foreign, testLogin("Elsewhere"))))
    val empty = "0000aaaa-0000-4000-8000-000000000002"
    w.rows[empty] = WireRecord(empty, ++w.latestRev, null)

    val copy = p.session.checkServerCopy()

    assertEquals(EntryCounts(logins = 1, cards = 1, notes = 1), copy.counts)
    assertEquals(4, copy.opened)
    assertEquals(2, copy.unreadable)
  }

  @Test fun anotherVaultsCopyOpensNothing() {
    val p = syncedPhone()
    val otherKey = ByteArray(32) { 9 }
    for ((id, r) in w.rows.toList()) w.rows[id] = r.copy(ciphertext = SyncWire.toBase64(VaultFormat.sealEntry(otherKey, id, testLogin("x"))))
    val copy = p.session.checkServerCopy()
    assertEquals(0, copy.opened)
    assertEquals(w.rows.size, copy.unreadable)
    assertEquals(EntryCounts(), copy.counts)
  }

  @Test fun aSettingsChangeNotYetSentShowsAsADifferentHeader() {
    val p = syncedPhone()
    assertTrue(p.session.changePassword(password, "a brand new master password".toCharArray()))
    assertFalse(p.session.checkServerCopy().sameHeader)
    p.session.sync()
    assertTrue(p.session.checkServerCopy().sameHeader)
  }

  @Test fun aRefusedOrOfflineCheckLeavesSyncAsItWas() {
    val p = syncedPhone()
    val state = p.settings.state
    w.offline = true
    assertThrows(SyncOfflineError::class.java) { p.session.checkServerCopy() }
    assertEquals(state, p.settings.state)
    w.offline = false
    w.readHash = "not-the-read-token"
    assertThrows(SyncAuthError::class.java) { p.session.checkServerCopy() }
    assertEquals(state, p.settings.state) // a real sync would now ask for sign-in; this check never does
    assertEquals(SyncMode.ON, p.settings.state.mode)
  }

  @Test fun noCheckWithSyncOffOrTheVaultLocked() {
    val off = TestPhone(w.t)
    off.vault.setUp(password, recoveryKey, fast)
    refused("sync off") { off.session.checkServerCopy() }
    assertTrue(w.calls.isEmpty())

    val p = syncedPhone()
    val calls = w.calls.size
    p.vault.lock()
    refused("locked") { p.session.checkServerCopy() }
    assertEquals(calls, w.calls.size)
  }

  @Test fun theRecoveryKeyIsProvedWithoutChangingAnything() {
    val p = TestPhone(null)
    p.vault.setUp(password, recoveryKey, fast)
    val header = p.store.header()
    val writes = p.store.writes
    assertTrue(p.vault.recoveryKeyOpens(recoveryKey))
    assertFalse(p.vault.recoveryKeyOpens(ByteArray(20) { 3 }))
    assertFalse(p.vault.recoveryKeyOpens(ByteArray(19)))
    assertEquals(header, p.store.header())
    assertEquals(writes, p.store.writes)
    assertTrue(p.vault.isUnlocked)

    val fresh = p.vault.newRecoveryKey(password)!!
    assertFalse(p.vault.recoveryKeyOpens(recoveryKey)) // the old key stops working
    assertTrue(p.vault.recoveryKeyOpens(fresh))

    p.vault.lock()
    refused("locked") { p.vault.recoveryKeyOpens(fresh) }
  }
}
