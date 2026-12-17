package expo.modules.strongroomvault.core

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Seeded fuzzing of the vault format from the shared vectors: a mutated header, wrap, record or backup file is refused cleanly
 * (null or the documented error, never another exception) and never opens to partial plaintext.
 */
class VaultFormatFuzzTest {
  private val v: JsonObject = Json.parseToJsonElement(javaClass.classLoader!!.getResource("vault-vectors.json")!!.readText()).jsonObject
  private fun JsonObject.hex(key: String) = this[key]!!.jsonPrimitive.content.fromHex()
  private val headerJson = v["header"]!!.toString()
  private val vaultKey = v.hex("vaultKey")
  private val record = v["records"]!!.jsonArray[0].jsonObject
  private val recordId = record["id"]!!.jsonPrimitive.content
  private val sealed = record.hex("sealed")

  @Test fun mutatedHeaderJsonIsReadOrRefusedNeverThrown() {
    val f = FuzzKit(0x5eed0030)
    val others = listOf(headerJson, v["accountKey"]!!.jsonObject["header"]!!.toString(), "{\"version\":1.0}", "[[[[[[]]]]]]", "1e999", "\"\\ud800\"")
    var read = 0
    repeat(4000) {
      var text = f.pick(others.take(2))
      repeat(1 + f.int(3)) { text = f.mutate(text, f.pick(others)) }
      val h = try {
        FuzzKit.timed(1000, { text }) { Header.fromJson(text) }
      } catch (e: Throwable) {
        throw AssertionError("Header.fromJson threw $e for $text")
      }
      if (h != null) {
        read++
        assertEquals(VaultFormat.VERSION, h.version)
        assertEquals(16, h.salt.size)
        // What it read writes back to a header that reads the same.
        assertEquals(text, h, Header.fromJson(h.toJson()))
      }
    }
    assertTrue("only $read read", read > 50)
  }

  @Test fun everyMutationOfASealedRecordOpensToNothing() {
    val f = FuzzKit(0x5eed0031)
    assertNotNull(VaultFormat.openEntry(vaultKey, recordId, sealed))
    repeat(3000) {
      val bad = f.mutate(sealed)
      if (bad.contentEquals(sealed)) return@repeat
      assertNull(VaultFormat.openEntry(vaultKey, recordId, bad))
      assertNull(Crypto.open(vaultKey, bad, "strongroom/v1/record/$recordId".toByteArray()))
    }
    // The right bytes under another id, or a key one bit off, open nothing either.
    assertNull(VaultFormat.openEntry(vaultKey, recordId.dropLast(1) + "2", sealed))
    for (bit in 0 until 256 step 7) {
      val key = vaultKey.copyOf().also { it[bit / 8] = (it[bit / 8].toInt() xor (1 shl bit % 8)).toByte() }
      assertNull(VaultFormat.openEntry(key, recordId, sealed))
    }
  }

  @Test fun everyMutationOfTheRecoveryWrapOpensToNothing() {
    val f = FuzzKit(0x5eed0032)
    val h = Header.fromJson(headerJson)!!
    val recovery = v["recovery"]!!.jsonObject.hex("key")
    assertArrayEquals(vaultKey, VaultFormat.unlockWithRecovery(h, recovery))
    repeat(2000) {
      val wrap = f.mutate(h.recoveryWrap)
      if (wrap.contentEquals(h.recoveryWrap)) return@repeat
      assertNull(VaultFormat.unlockWithRecovery(h.copy(recoveryWrap = wrap), recovery))
      val key = f.mutate(recovery)
      if (!key.contentEquals(recovery)) assertNull(VaultFormat.unlockWithRecovery(h, key))
    }
  }

  @Test fun everyMutationOfThePasswordWrapOpensToNothing() {
    val f = FuzzKit(0x5eed0033)
    val h = Header.fromJson(headerJson)!!
    val wrapKey = v["password"]!!.jsonObject.hex("wrapKey")
    assertArrayEquals(vaultKey, VaultFormat.openPasswordWrap(h, wrapKey))
    repeat(2000) {
      val wrap = f.mutate(h.passwordWrap)
      if (!wrap.contentEquals(h.passwordWrap)) assertNull(VaultFormat.openPasswordWrap(h.copy(passwordWrap = wrap), wrapKey))
    }
  }

  @Test fun mutatedEntryJsonDecodesOrIsNullNeverThrows() {
    val f = FuzzKit(0x5eed0034)
    val plain = String(Crypto.open(vaultKey, sealed, "strongroom/v1/record/$recordId".toByteArray())!!, Charsets.UTF_8)
    val samples = listOf(
      plain,
      EntryJson.encode(Entry.Card("C", "H", "4111", 1, 2030, "123", "", 1)),
      EntryJson.encode(Entry.Pass("P", "code", PassFormat.QR, "", 1)),
      EntryJson.encode(Entry.Login("L", "u", "p", emptyList(), emptyList(), "", 1, "otpauth://totp/A:b?secret=" + "C".repeat(32))),
    )
    repeat(4000) {
      var text = f.pick(samples)
      repeat(1 + f.int(3)) { text = f.mutate(text, f.pick(samples)) }
      val e = try {
        FuzzKit.timed(1000, { text }) { EntryJson.decode(text) }
      } catch (t: Throwable) {
        throw AssertionError("EntryJson.decode threw $t for $text")
      }
      if (e != null) assertEquals(text, e, EntryJson.decode(EntryJson.encode(e)))
    }
  }

  @Test fun mutatedBackupFilesAreRefusedWithBackupErrorAndNeverPassTheMac() {
    val f = FuzzKit(0x5eed0035)
    val macKey = ByteArray(32) { 7 }
    val records = mapOf(recordId to sealed, "00000000-0000-4000-8000-000000000002" to sealed.copyOf().also { it[20] = 1 })
    val file = BackupFormat.encode(headerJson, records, macKey)
    assertTrue(BackupFormat.macMatches(BackupFormat.decode(file), macKey))
    val text = String(file, Charsets.UTF_8)
    repeat(3000) {
      val bytes = if (f.chance(0.5)) f.mutate(file) else f.mutate(text, f.junk(6)).toByteArray(Charsets.UTF_8)
      if (bytes.contentEquals(file)) return@repeat
      val b = try {
        FuzzKit.timed(1000, { String(bytes, Charsets.UTF_8) }) { BackupFormat.decode(bytes) }
      } catch (e: BackupError) {
        assertTrue(e.message in setOf(BackupError.NOT_A_BACKUP, BackupError.NEWER, BackupError.DAMAGED))
        return@repeat
      } catch (t: Throwable) {
        throw AssertionError("BackupFormat.decode threw $t for ${String(bytes, Charsets.UTF_8)}")
      }
      // A file that still reads passes the MAC only if nothing the MAC covers changed (JSON spacing or an unknown key, say).
      val same = b.headerJson == headerJson && b.version == BackupFormat.VERSION && b.records.keys == records.keys &&
        records.all { (id, s) -> s.contentEquals(b.records[id]) }
      if (!same) assertFalse(String(bytes, Charsets.UTF_8), BackupFormat.macMatches(b, macKey))
    }
  }
}
