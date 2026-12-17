package expo.modules.strongroomvault.core

import java.io.File
import java.time.LocalDate
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.After
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

// The sealed backup file end to end; needs the real crypto (BouncyCastle), so it runs in the module's Gradle tests.
class VaultBackupTest {
  private val fast = KdfParams(1024, 1, 1)
  private val password = "correct horse battery staple".toCharArray()
  private val recoveryKey = ByteArray(20) { (it + 1).toByte() }
  private val totp = "otpauth://totp/Bank:me?secret=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA&issuer=Bank"

  @Before fun lowerKdfFloor() {
    KdfParams.testFloor = fast
  }

  @After fun clearKdfFloor() {
    KdfParams.testFloor = null
  }

  private fun vectors(): JsonObject {
    val text = javaClass.classLoader?.getResource("vault-vectors.json")?.readText() ?: File("src/test/resources/vault-vectors.json").readText()
    return Json.parseToJsonElement(text).jsonObject
  }

  private fun refused(message: String, block: () -> Unit) =
    assertEquals(message, assertThrows(IllegalStateException::class.java) { block() }.message)

  private fun damaged(block: () -> Unit) = assertEquals(BackupError.DAMAGED, assertThrows(BackupError::class.java) { block() }.message)

  private fun fullPhone(): TestPhone {
    val p = TestPhone(null)
    p.vault.setUp(password, recoveryKey, fast)
    p.vault.put(null, Entry.Login("Bank", "me", "pw-Bank", listOf(Site(true, "bank.example")), emptyList(), "note", 0, totp))
    p.vault.put(null, Entry.Card("Visa", "Sam", "4111111111111111", 1, 2030, "123", "", 0))
    p.vault.put(null, Entry.Note("Wifi", "secret text", 0))
    p.vault.put(null, Entry.Pass("Gym", "1234567890128", PassFormat.EAN13, "desk", 0, LocalDate.of(2027, 3, 31)))
    p.vault.delete(p.vault.put(null, testLogin("Gone")))
    return p
  }

  private fun untouched(p: TestPhone) {
    assertNull(p.store.header())
    assertTrue(p.store.records.isEmpty())
    assertFalse(p.vault.isUnlocked)
  }

  @Test fun theSharedVectorsMakeABackupThatOpensWithTheVectorPassword() {
    val v = vectors()
    val records = v.getValue("records").jsonArray.associate { r ->
      val o = r.jsonObject
      o.getValue("id").jsonPrimitive.content to o.getValue("sealed").jsonPrimitive.content.fromHex()
    }
    val vaultKey = v.getValue("vaultKey").jsonPrimitive.content.fromHex()
    val bytes = VaultBackup.write(v.getValue("header").toString(), records, vaultKey)
    val b = BackupFormat.decode(bytes)
    assertFalse(VaultBackup.needsAccountKey(b))
    val pw = v.getValue("password").jsonObject.getValue("text").jsonPrimitive.content.toCharArray()
    assertArrayEquals(vaultKey, VaultBackup.open(b, pw, null))
    val types = b.records.map { (id, sealed) -> VaultFormat.openEntry(vaultKey, id, sealed)!!::class.simpleName!! }
    assertEquals(listOf("Card", "Deleted", "Login", "Login", "Note"), types.sorted()) // the file keeps records in id order
    assertNull(VaultBackup.open(b, "wrong password".toCharArray(), null))
  }

  @Test fun everyKindOfEntryRoundTripsPassesTooAndSyncStaysOff() {
    val p = fullPhone()
    val bytes = p.vault.backup()
    val text = String(bytes, Charsets.UTF_8)
    for (plain in listOf("pw-Bank", "4111111111111111", "secret text", "1234567890128", "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA")) {
      assertFalse(plain, text.contains(plain)) // nothing in the file is plaintext
    }

    val fresh = TestPhone(null)
    fresh.settings.state = SyncState(mode = SyncMode.NEEDS_SIGN_IN, lastSyncAt = 5)
    assertEquals(0, fresh.session.restore(BackupFormat.decode(bytes), password, null))
    assertTrue(fresh.vault.isUnlocked)
    assertEquals(p.vault.all(), fresh.vault.all())
    assertEquals(4, fresh.vault.all().size)
    assertEquals(totp, (fresh.vault.all().values.single { it is Entry.Login } as Entry.Login).totp)
    assertEquals(LocalDate.of(2027, 3, 31), (fresh.vault.all().values.single { it is Entry.Pass } as Entry.Pass).expiresOn)
    assertEquals(p.store.header(), fresh.store.header())
    assertEquals(SyncState(), fresh.settings.state)
    assertEquals(0, fresh.vault.unreadable)
    fresh.vault.lock()
    assertTrue(fresh.vault.unlock(password))
    assertTrue(fresh.vault.recoveryKeyOpens(recoveryKey))
  }

  @Test fun anEntryThisVersionCantOpenIsKeptUnchangedAndCounted() {
    val p = fullPhone()
    val k = p.vault.keyCopy()!!
    val future = "00000000-0000-4000-8000-0000000000f1"
    val sealed = Crypto.seal(k, Crypto.utf8("""{"type":"hologram","name":"From a newer Strongroom","updatedAt":1}"""), Crypto.utf8("strongroom/v1/record/$future"))
    p.store.putAll(mapOf(future to sealed))
    val bytes = p.vault.backup()

    val fresh = TestPhone(null)
    assertEquals(1, fresh.session.restore(BackupFormat.decode(bytes), password, null))
    assertEquals(1, fresh.vault.unreadable)
    assertArrayEquals(sealed, fresh.store.all().getValue(future))
    assertEquals(p.vault.all(), fresh.vault.all())
  }

  @Test fun recordsLeftByAnEarlierFailedRestoreNeverMixIn() {
    val bytes = fullPhone().vault.backup()
    val fresh = TestPhone(null)
    val orphan = "00000000-0000-4000-8000-0000000000aa"
    fresh.store.putAll(mapOf(orphan to byteArrayOf(1, 2, 3)))
    fresh.store.headerWriteFails = true
    assertThrows(IllegalStateException::class.java) { fresh.session.restore(BackupFormat.decode(bytes), password, null) }
    assertNull(fresh.store.header())
    assertEquals(setOf(orphan), fresh.store.all().keys) // all or nothing: the failed write added no record either
    fresh.store.headerWriteFails = false
    assertEquals(0, fresh.session.restore(BackupFormat.decode(bytes), password, null))
    assertEquals(BackupFormat.decode(bytes).records.keys, fresh.store.all().keys)
    assertEquals(0, fresh.vault.unreadable)
  }

  @Test fun aWrongPasswordWritesNothing() {
    val bytes = fullPhone().vault.backup()
    val fresh = TestPhone(null)
    assertNull(fresh.session.restore(BackupFormat.decode(bytes), "not the password".toCharArray(), null))
    untouched(fresh)
  }

  @Test fun aTamperedFileIsRefusedBeforeAnythingIsWritten() {
    val bytes = fullPhone().vault.backup()
    val b = BackupFormat.decode(bytes)
    val id = b.records.keys.first { it != KEY_CHECK_ID }
    val flipped = b.records.getValue(id).copyOf().also { it[it.size - 1] = (it[it.size - 1].toInt() xor 1).toByte() }
    val fresh = TestPhone(null)
    damaged { fresh.session.restore(Backup(b.headerJson, b.records + (id to flipped), b.mac), password, null) }
    damaged { fresh.session.restore(Backup(b.headerJson, b.records - id, b.mac), password, null) }
    damaged { fresh.session.restore(Backup(b.headerJson.replace("\"version\":1", "\"version\":2"), b.records, b.mac), password, null) }
    val badMac = b.mac.copyOf().also { it[0] = (it[0].toInt() xor 1).toByte() }
    damaged { fresh.session.restore(Backup(b.headerJson, b.records, badMac), password, null) }
    untouched(fresh)
  }

  @Test fun aNewerFormatIsRefused() {
    val text = String(fullPhone().vault.backup(), Charsets.UTF_8).replace("\"version\":1,\"header\"", "\"version\":2,\"header\"")
    assertEquals(BackupError.NEWER, assertThrows(BackupError::class.java) { BackupFormat.decode(text.toByteArray()) }.message)
  }

  @Test fun aPhoneWithAVaultIsNeverRestoredOver() {
    val bytes = fullPhone().vault.backup()
    val other = TestPhone(null)
    other.vault.setUp(password, recoveryKey, fast)
    val before = other.store.all()
    refused("already set up") { other.session.restore(BackupFormat.decode(bytes), password, null) }
    assertEquals(before.keys, other.store.all().keys)
  }

  @Test fun aVaultWithAnAccountKeyNeedsItAndKeepsItForTheNextUnlock() {
    val w = FakeWorker()
    val p = TestPhone(w.t)
    p.vault.setUp(password, recoveryKey, fast)
    p.vault.put(null, testLogin("Bank"))
    val ak = p.session.enable(SETUP_TOKEN, password, recoveryKey)!!
    val b = BackupFormat.decode(p.vault.backup())
    assertTrue(VaultBackup.needsAccountKey(b))

    val fresh = TestPhone(w.t)
    assertThrows(AccountKeyRequired::class.java) { fresh.session.restore(b, password, null) }
    assertNull(fresh.session.restore(b, password, ByteArray(20) { 9 }))
    untouched(fresh)
    assertEquals(0, fresh.session.restore(b, password, ak))
    assertArrayEquals(ak, fresh.secrets.get(SyncSecret.ACCOUNT_KEY))
    assertEquals(SyncMode.OFF, fresh.settings.state.mode)
    fresh.vault.lock()
    assertTrue(fresh.vault.unlock(password))

    // Signing in afterwards follows the usual rules: the same vault on the server is taken, and the phone syncs.
    fresh.session.signIn(password, ak)
    assertEquals(SyncMode.ON, fresh.settings.state.mode)
    assertEquals(listOf("Bank"), fresh.names())
  }
}
