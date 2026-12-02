package expo.modules.opentunnelnative.core

import java.nio.ByteBuffer
import java.nio.CharBuffer
import java.nio.charset.StandardCharsets
import java.security.SecureRandom
import javax.crypto.AEADBadTagException
import javax.crypto.Cipher
import javax.crypto.Mac
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

/**
 * The sealed file behind Settings > "Export my settings" (B2). Pure Kotlin on javax.crypto only, so the JVM tests run it as is.
 *
 * Layout, all of the header also authenticated as GCM associated data:
 * ```
 * 0   8  magic "TWSEALED"
 * 8   1  format version (1)
 * 9   1  key derivation (1 = PBKDF2-HMAC-SHA256)
 * 10  4  iterations, big-endian (600,000 when written)
 * 14  1  salt length (16), then the salt
 * 31  1  nonce length (12), then the nonce
 * 44  …  AES-256-GCM ciphertext with its 16-byte tag
 * ```
 * The passphrase is turned into UTF-8 bytes without a String and cleared after use, as are the derived key and the plaintext
 * the caller hands in. Nothing here logs; a wrong passphrase and a changed byte both fail the GCM tag and read the same.
 */
object SealedExport {
  val MAGIC: ByteArray = "TWSEALED".toByteArray(StandardCharsets.US_ASCII)
  const val FORMAT_VERSION = 1
  const val KDF_PBKDF2_SHA256 = 1
  const val ITERATIONS = 600_000
  /** A file asking for more than this is refused before any work: it could hold the phone for minutes. */
  const val MAX_ITERATIONS = 10_000_000
  const val SALT_BYTES = 16
  const val NONCE_BYTES = 12
  const val KEY_BYTES = 32
  const val TAG_BITS = 128
  const val MIN_PASSPHRASE_CHARS = 12
  /** Settings and rules for every app on a phone fit many times over. */
  const val MAX_FILE_BYTES = 1 shl 20
  const val HEADER_BYTES = 8 + 1 + 1 + 4 + 1 + SALT_BYTES + 1 + NONCE_BYTES

  class Header(val version: Int, val kdf: Int, val iterations: Int, val salt: ByteArray, val nonce: ByteArray)

  sealed interface Inspected {
    class Ok(val header: Header) : Inspected
    /** Not a TunnelWall sealed file at all (wrong start). */
    object NotThisFormat : Inspected
    /** Made by a newer TunnelWall: refused, never guessed at. */
    class Newer(val version: Int) : Inspected
    /** Starts like ours but the header is broken, too short, too big or asks for unsafe parameters. */
    object Damaged : Inspected
  }

  sealed interface Opened {
    class Ok(val plaintext: ByteArray) : Opened
    /** The GCM tag did not match: the passphrase is wrong or a byte of the file was changed. Nothing is returned. */
    object WrongPassphraseOrChanged : Opened
    object NotThisFormat : Opened
    class Newer(val version: Int) : Opened
    object Damaged : Opened
  }

  private val secureRandom = SecureRandom()

  /**
   * Seals [plaintext] under [passphrase] (at least [MIN_PASSPHRASE_CHARS] characters). [iterations] and [random] are open for
   * tests only; the app always uses the defaults. The passphrase array is left for the caller to clear.
   */
  fun seal(
    plaintext: ByteArray,
    passphrase: CharArray,
    iterations: Int = ITERATIONS,
    random: (ByteArray) -> Unit = { secureRandom.nextBytes(it) },
  ): ByteArray {
    require(passphrase.size >= MIN_PASSPHRASE_CHARS) { "passphrase too short" }
    require(iterations in 1..MAX_ITERATIONS) { "iterations out of range" }
    require(plaintext.size <= MAX_FILE_BYTES - HEADER_BYTES - TAG_BITS / 8) { "too large" }
    val salt = ByteArray(SALT_BYTES).also(random)
    val nonce = ByteArray(NONCE_BYTES).also(random)
    val header = header(iterations, salt, nonce)
    val key = deriveKey(passphrase, salt, iterations)
    try {
      val cipher = Cipher.getInstance("AES/GCM/NoPadding")
      cipher.init(Cipher.ENCRYPT_MODE, SecretKeySpec(key, "AES"), GCMParameterSpec(TAG_BITS, nonce))
      cipher.updateAAD(header)
      return header + cipher.doFinal(plaintext)
    } finally {
      key.fill(0)
    }
  }

  /** Reads only the header, so a picked file can be refused (not ours, newer, broken) before the passphrase is asked for. */
  fun inspect(file: ByteArray, minIterations: Int = ITERATIONS): Inspected {
    if (file.size < MAGIC.size || !file.copyOfRange(0, MAGIC.size).contentEquals(MAGIC)) return Inspected.NotThisFormat
    if (file.size < MAGIC.size + 1) return Inspected.Damaged
    val version = file[MAGIC.size].toInt() and 0xff
    if (version > FORMAT_VERSION) return Inspected.Newer(version)
    if (version != FORMAT_VERSION) return Inspected.Damaged
    if (file.size > MAX_FILE_BYTES || file.size < HEADER_BYTES + TAG_BITS / 8) return Inspected.Damaged
    val buffer = ByteBuffer.wrap(file, MAGIC.size + 1, HEADER_BYTES - MAGIC.size - 1)
    val kdf = buffer.get().toInt() and 0xff
    val iterations = buffer.int
    if (kdf != KDF_PBKDF2_SHA256 || iterations < minIterations || iterations > MAX_ITERATIONS) return Inspected.Damaged
    if ((buffer.get().toInt() and 0xff) != SALT_BYTES) return Inspected.Damaged
    val salt = ByteArray(SALT_BYTES).also { buffer.get(it) }
    if ((buffer.get().toInt() and 0xff) != NONCE_BYTES) return Inspected.Damaged
    val nonce = ByteArray(NONCE_BYTES).also { buffer.get(it) }
    return Inspected.Ok(Header(version, kdf, iterations, salt, nonce))
  }

  /** Checks the whole file against the GCM tag before anything is returned; the caller changes nothing unless this is [Opened.Ok]. */
  fun open(file: ByteArray, passphrase: CharArray, minIterations: Int = ITERATIONS): Opened {
    val header = when (val inspected = inspect(file, minIterations)) {
      is Inspected.Ok -> inspected.header
      is Inspected.NotThisFormat -> return Opened.NotThisFormat
      is Inspected.Newer -> return Opened.Newer(inspected.version)
      is Inspected.Damaged -> return Opened.Damaged
    }
    if (passphrase.isEmpty()) return Opened.WrongPassphraseOrChanged
    val key = deriveKey(passphrase, header.salt, header.iterations)
    try {
      val cipher = Cipher.getInstance("AES/GCM/NoPadding")
      cipher.init(Cipher.DECRYPT_MODE, SecretKeySpec(key, "AES"), GCMParameterSpec(TAG_BITS, header.nonce))
      cipher.updateAAD(file, 0, HEADER_BYTES)
      return Opened.Ok(cipher.doFinal(file, HEADER_BYTES, file.size - HEADER_BYTES))
    } catch (_: AEADBadTagException) {
      return Opened.WrongPassphraseOrChanged
    } finally {
      key.fill(0)
    }
  }

  private fun header(iterations: Int, salt: ByteArray, nonce: ByteArray): ByteArray =
    ByteBuffer.allocate(HEADER_BYTES)
      .put(MAGIC)
      .put(FORMAT_VERSION.toByte())
      .put(KDF_PBKDF2_SHA256.toByte())
      .putInt(iterations)
      .put(SALT_BYTES.toByte())
      .put(salt)
      .put(NONCE_BYTES.toByte())
      .put(nonce)
      .array()

  private fun deriveKey(passphrase: CharArray, salt: ByteArray, iterations: Int): ByteArray {
    val encoded = StandardCharsets.UTF_8.newEncoder().encode(CharBuffer.wrap(passphrase))
    val password = ByteArray(encoded.remaining()).also { encoded.get(it) }
    encoded.clear()
    while (encoded.hasRemaining()) encoded.put(0)
    try {
      return pbkdf2HmacSha256(password, salt, iterations, KEY_BYTES)
    } finally {
      password.fill(0)
    }
  }

  /**
   * PBKDF2 (RFC 8018) with HMAC-SHA256 over the passphrase's UTF-8 bytes. Written out on javax.crypto.Mac rather than through
   * SecretKeyFactory so that the bytes a passphrase becomes are the same on every Android version and on the JVM.
   */
  internal fun pbkdf2HmacSha256(password: ByteArray, salt: ByteArray, iterations: Int, length: Int): ByteArray {
    require(password.isNotEmpty() && iterations >= 1 && length >= 1)
    val mac = Mac.getInstance("HmacSHA256")
    mac.init(SecretKeySpec(password, "HmacSHA256"))
    val block = mac.macLength
    val out = ByteArray(length)
    val u = ByteArray(block)
    val t = ByteArray(block)
    var index = 1
    var offset = 0
    while (offset < length) {
      mac.update(salt)
      mac.update(byteArrayOf((index ushr 24).toByte(), (index ushr 16).toByte(), (index ushr 8).toByte(), index.toByte()))
      mac.doFinal(u, 0)
      u.copyInto(t)
      for (i in 1 until iterations) {
        mac.update(u)
        mac.doFinal(u, 0)
        for (j in 0 until block) t[j] = (t[j].toInt() xor u[j].toInt()).toByte()
      }
      val take = minOf(block, length - offset)
      t.copyInto(out, offset, 0, take)
      offset += take
      index++
    }
    u.fill(0)
    t.fill(0)
    return out
  }
}
