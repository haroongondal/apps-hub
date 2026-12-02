package expo.modules.nexuslinks.core

import java.util.Random

// The code in each AI prompt's fences on Android (preferred over any global crypto.getRandomValues): SecureRandom bytes as hex.
object Nonce {
  const val MIN_BYTES = 8
  const val MAX_BYTES = 32

  fun hex(random: Random, bytes: Int): String {
    val out = ByteArray(bytes.coerceIn(MIN_BYTES, MAX_BYTES))
    random.nextBytes(out)
    return out.joinToString("") { "%02x".format(it.toInt() and 0xFF) }
  }
}
