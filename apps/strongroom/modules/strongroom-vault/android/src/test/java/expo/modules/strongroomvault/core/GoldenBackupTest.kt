package expo.modules.strongroomvault.core

import java.io.File
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.After
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

// backup-v1.strongroom is a version 1 backup file frozen on 2026-12-02 (made by VaultBackup.write from vault-vectors.json).
// Whatever later builds change in the writer, a file the owner saved with 2.0.0 must still restore.
class GoldenBackupTest {
  @Before fun lowerKdfFloor() {
    KdfParams.testFloor = KdfParams(1024, 1, 1)
  }

  @After fun clearKdfFloor() {
    KdfParams.testFloor = null
  }

  private fun resource(name: String): ByteArray =
    javaClass.classLoader?.getResource(name)?.readBytes() ?: File("src/test/resources/$name").readBytes()

  private val vectors: JsonObject get() = Json.parseToJsonElement(String(resource("vault-vectors.json"))).jsonObject

  @Test fun theFrozenVersion1BackupRestoresEveryRecordOnAFreshPhone() {
    val file = resource("backup-v1.strongroom")
    val b = BackupFormat.decode(file)
    assertEquals(vectors.getValue("header").toString(), b.headerJson)
    val password = vectors.getValue("password").jsonObject.getValue("text").jsonPrimitive.content.toCharArray()
    val fresh = TestPhone(null)
    assertEquals(0, fresh.session.restore(b, password, null))
    assertTrue(fresh.vault.isUnlocked)
    assertEquals(b.records.keys + "key-check", fresh.store.all().keys) // restore adds its own key check
    for ((id, sealed) in b.records) assertArrayEquals(id, sealed, fresh.store.all().getValue(id))
    val kinds = fresh.vault.all().values.map { it::class.simpleName!! }.sorted()
    assertEquals(listOf("Card", "Login", "Login", "Note"), kinds) // the fifth record is a deletion
    fresh.vault.lock()
    assertTrue(fresh.vault.unlock(password))
  }

  @Test fun theFrozenFileStillReadsAsVersion1() {
    val text = String(resource("backup-v1.strongroom"), Charsets.UTF_8)
    assertTrue(text.startsWith("""{"format":"strongroom-backup","version":1,"""))
  }
}
