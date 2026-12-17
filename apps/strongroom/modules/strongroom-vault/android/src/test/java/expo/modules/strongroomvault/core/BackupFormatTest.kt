package expo.modules.strongroomvault.core

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

class BackupFormatTest {
  private val macKey = ByteArray(32) { 5 }
  private val header = """{"version":1,"kdf":{"memoryKiB":1024,"iterations":1,"parallelism":1},"salt":"AAECAwQFBgcICQoLDA0ODw==","passwordWrap":"AQ==","recoveryWrap":"Ag=="}"""
  private val records = linkedMapOf(
    "00000000-0000-4000-8000-000000000002" to byteArrayOf(9, 8, 7),
    "key-check" to byteArrayOf(1),
    "00000000-0000-4000-8000-000000000001" to byteArrayOf(1, 2, 3, 4),
  )

  private fun file() = BackupFormat.encode(header, records, macKey)

  private fun edit(change: (MutableMap<String, JsonElement>) -> Unit): ByteArray {
    val o = Json.parseToJsonElement(String(file(), Charsets.UTF_8)).jsonObject.toMutableMap()
    change(o)
    return JsonObject(o).toString().toByteArray(Charsets.UTF_8)
  }

  private fun refused(reason: String, bytes: ByteArray) = assertEquals(reason, assertThrows(BackupError::class.java) { BackupFormat.decode(bytes) }.message)

  @Test fun aFileReadsBackAsItWasWritten() {
    val b = BackupFormat.decode(file())
    assertEquals(header, b.headerJson)
    assertEquals(records.keys.sorted(), b.records.keys.toList()) // written in id order
    for ((id, sealed) in records) assertArrayEquals(sealed, b.records.getValue(id))
    assertTrue(BackupFormat.macMatches(b, macKey))
    assertFalse(BackupFormat.macMatches(b, ByteArray(32) { 6 }))
    val o = Json.parseToJsonElement(String(file(), Charsets.UTF_8)).jsonObject
    assertEquals(JsonPrimitive("strongroom-backup"), o["format"])
    assertEquals(JsonPrimitive(1), o["version"])
  }

  @Test fun aChangedDroppedOrRenamedRecordFailsTheMac() {
    val changed = Backup(header, records + ("key-check" to byteArrayOf(2)), BackupFormat.decode(file()).mac)
    assertFalse(BackupFormat.macMatches(changed, macKey))
    val dropped = Backup(header, records - "key-check", BackupFormat.decode(file()).mac)
    assertFalse(BackupFormat.macMatches(dropped, macKey))
    val renamed = Backup(header, records.mapKeys { (id, _) -> if (id == "key-check") "key-check2" else id }, BackupFormat.decode(file()).mac)
    assertFalse(BackupFormat.macMatches(renamed, macKey))
    val otherHeader = Backup(header.replace("1024", "2048"), records, BackupFormat.decode(file()).mac)
    assertFalse(BackupFormat.macMatches(otherHeader, macKey))
  }

  // A reader whose newest format is 2 stands in for raising VERSION: a version 1 file must still open, and its MAC is checked
  // with the 1 written in it, so a file whose version number was rewritten fails.
  @Test fun aVersion1FileStillOpensAfterTheFormatMovesOnAndItsVersionNumberIsBoundToTheMac() {
    val v1 = BackupFormat.decode(file(), newest = 2)
    assertEquals(1, v1.version)
    assertTrue(BackupFormat.macMatches(v1, macKey))
    val v2 = BackupFormat.decode(BackupFormat.encode(header, records, macKey, version = 2), newest = 2)
    assertEquals(2, v2.version)
    assertTrue(BackupFormat.macMatches(v2, macKey))
    assertFalse(v1.mac.contentEquals(v2.mac))
    val relabelled = BackupFormat.decode(edit { it["version"] = JsonPrimitive(2) }, newest = 2)
    assertFalse(BackupFormat.macMatches(relabelled, macKey))
    assertFalse(BackupFormat.macMatches(Backup(v1.headerJson, v1.records, v1.mac, version = 2), macKey))
  }

  @Test fun aNewerFormatIsRefusedAndSaysSo() {
    refused(BackupError.NEWER, edit { it["version"] = JsonPrimitive(2) })
    refused(BackupError.DAMAGED, edit { it["version"] = JsonPrimitive(0) })
    refused(BackupError.DAMAGED, edit { it.remove("version") })
  }

  @Test fun otherFilesAreNotBackups() {
    refused(BackupError.NOT_A_BACKUP, "name,url,username,password\n".toByteArray())
    refused(BackupError.NOT_A_BACKUP, "{}".toByteArray())
    refused(BackupError.NOT_A_BACKUP, edit { it["format"] = JsonPrimitive("something-else") })
    refused(BackupError.NOT_A_BACKUP, ByteArray(BackupFormat.MAX_BYTES + 1) { ' '.code.toByte() })
    refused(BackupError.NOT_A_BACKUP, "[".repeat(100_000).toByteArray())
  }

  @Test fun aBrokenShapeIsDamaged() {
    refused(BackupError.DAMAGED, edit { it.remove("mac") })
    refused(BackupError.DAMAGED, edit { it["mac"] = JsonPrimitive("AAAA") })
    refused(BackupError.DAMAGED, edit { it["header"] = JsonPrimitive(1) })
    refused(BackupError.DAMAGED, edit { it["header"] = JsonPrimitive("x".repeat(5000)) })
    refused(BackupError.DAMAGED, edit { o ->
      val rs = o.getValue("records").jsonArray
      o["records"] = kotlinx.serialization.json.JsonArray(rs + rs.first())
    })
    refused(BackupError.DAMAGED, edit { o ->
      val first = o.getValue("records").jsonArray.first().jsonObject.toMutableMap().apply { put("sealed", JsonPrimitive("not base64!")) }
      o["records"] = kotlinx.serialization.json.JsonArray(listOf(JsonObject(first)))
    })
  }
}
