package expo.modules.strongroomvault.core

import java.io.ByteArrayOutputStream
import java.io.DataOutputStream
import java.security.MessageDigest
import java.util.Base64
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put

/** Why a backup file was refused; the message is the reason code the module turns into owner-ready copy. */
class BackupError(reason: String) : Exception(reason) {
  companion object {
    const val NOT_A_BACKUP = "not a backup"
    const val NEWER = "newer backup"
    const val DAMAGED = "backup damaged"
  }
}

/** A backup file's contents: the vault header exactly as stored, the records exactly as sealed (ciphertext), and a MAC over both and [version]. */
class Backup(val headerJson: String, val records: Map<String, ByteArray>, val mac: ByteArray, val version: Int = BackupFormat.VERSION)

/**
 * The sealed backup file (P8). Nothing in it is plaintext: the header holds only wrapped keys and the records are the vault's own
 * ciphertext. [mac] is HMAC-SHA-256 under a key derived from the vault key, so once the file opens, a record added, dropped or swapped is
 * caught. Pure: the MAC key comes in from VaultBackup.
 */
object BackupFormat {
  const val FORMAT = "strongroom-backup"
  const val VERSION = 1
  const val MAX_BYTES = 64 * 1024 * 1024
  private const val MAX_HEADER_CHARS = 4096
  private const val MAX_ID_CHARS = 128
  private const val MAC_BYTES = 32

  /** [version] is for tests that stand in for a later format; the app always writes [VERSION]. */
  fun encode(headerJson: String, records: Map<String, ByteArray>, macKey: ByteArray, version: Int = VERSION): ByteArray {
    val b64 = Base64.getEncoder()
    val sorted = records.toSortedMap()
    return buildJsonObject {
      put("format", FORMAT)
      put("version", version)
      put("header", headerJson)
      put("records", buildJsonArray {
        for ((id, sealed) in sorted) add(buildJsonObject {
          put("id", id)
          put("sealed", b64.encodeToString(sealed))
        })
      })
      put("mac", b64.encodeToString(mac(headerJson, sorted, macKey, version)))
    }.toString().toByteArray(Charsets.UTF_8)
  }

  /** Reads the file's shape only; whether it opens is VaultBackup's question. [newest] stands in for a later [VERSION] in tests. */
  fun decode(bytes: ByteArray, newest: Int = VERSION): Backup {
    if (bytes.size > MAX_BYTES) throw BackupError(BackupError.NOT_A_BACKUP)
    val o = try {
      Json.parseToJsonElement(String(bytes, Charsets.UTF_8)).jsonObject
    } catch (e: IllegalArgumentException) {
      throw BackupError(BackupError.NOT_A_BACKUP)
    } catch (e: StackOverflowError) {
      throw BackupError(BackupError.NOT_A_BACKUP)
    }
    if ((o["format"] as? JsonPrimitive)?.takeIf { it.isString }?.content != FORMAT) throw BackupError(BackupError.NOT_A_BACKUP)
    val version = try {
      o.getValue("version").jsonPrimitive.int
    } catch (e: Exception) {
      throw BackupError(BackupError.DAMAGED)
    }
    if (version > newest) throw BackupError(BackupError.NEWER)
    if (version < 1) throw BackupError(BackupError.DAMAGED)
    try {
      val b64 = Base64.getDecoder()
      val header = o.string("header")
      if (header.length > MAX_HEADER_CHARS) throw BackupError(BackupError.DAMAGED)
      val records = LinkedHashMap<String, ByteArray>()
      for (r in o.getValue("records").jsonArray) {
        val ro = r.jsonObject
        val id = ro.string("id")
        if (id.isEmpty() || id.length > MAX_ID_CHARS || id in records) throw BackupError(BackupError.DAMAGED)
        records[id] = b64.decode(ro.string("sealed"))
      }
      val mac = b64.decode(o.string("mac"))
      if (mac.size != MAC_BYTES) throw BackupError(BackupError.DAMAGED)
      return Backup(header, records, mac, version)
    } catch (e: BackupError) {
      throw e
    } catch (e: Exception) {
      throw BackupError(BackupError.DAMAGED) // a missing field, a wrong JSON type or bad Base64
    }
  }

  // Checked with the version written in the file, so raising VERSION never breaks an older file, and rewriting the number breaks the MAC.
  fun macMatches(b: Backup, macKey: ByteArray): Boolean = MessageDigest.isEqual(b.mac, mac(b.headerJson, b.records.toSortedMap(), macKey, b.version))

  // Length-prefixed fields in id order, so no two different files share an input.
  private fun mac(headerJson: String, sorted: Map<String, ByteArray>, macKey: ByteArray, version: Int): ByteArray {
    val buf = ByteArrayOutputStream()
    DataOutputStream(buf).use { out ->
      fun field(b: ByteArray) {
        out.writeInt(b.size)
        out.write(b)
      }
      field("$FORMAT/v$version".toByteArray(Charsets.UTF_8))
      field(headerJson.toByteArray(Charsets.UTF_8))
      out.writeInt(sorted.size)
      for ((id, sealed) in sorted) {
        field(id.toByteArray(Charsets.UTF_8))
        field(sealed)
      }
    }
    val m = Mac.getInstance("HmacSHA256")
    m.init(SecretKeySpec(macKey, "HmacSHA256"))
    return m.doFinal(buf.toByteArray())
  }

  private fun JsonObject.string(key: String): String {
    val p = getValue(key).jsonPrimitive
    if (!p.isString) throw IllegalArgumentException("$key is not a string")
    return p.content
  }
}
