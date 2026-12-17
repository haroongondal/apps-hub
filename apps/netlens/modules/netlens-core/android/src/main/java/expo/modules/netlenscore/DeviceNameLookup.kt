package expo.modules.netlenscore

// Pure twin of buildPtrQuery / parsePtrAnswer (packages/core name-formats.ts) and alertDeviceName (new-devices.ts); no Android imports.
// DeviceNameLookupTest runs packages/core/fixtures/ptr-cases.json, the same file the TS tests read.
// Used only by the background new-device check: one reverse lookup per notified address, sent to the default gateway on UDP 53.
object DeviceNameLookup {
  const val PORT = 53
  const val TIMEOUT_MS = 350
  const val NAME_MAX = 32
  private const val ID = 0x4e44

  private val SAFE_LABEL = Regex("^[A-Za-z0-9_-]+$")
  private val LETTER = Regex("[A-Za-z]")
  private val ADDRESS_LIKE = Regex("(\\d{1,3}[-_]){3}\\d{1,3}")

  /** A fixed id is fine: the reply is accepted only from the gateway's own address on the socket this query left from. */
  fun queryId(): Int = ID

  fun buildPtrQuery(ip: String, id: Int): ByteArray {
    val labels = ip.split('.').reversed() + listOf("in-addr", "arpa")
    val out = ArrayList<Int>()
    out += listOf((id shr 8) and 0xff, id and 0xff, 0x01, 0x00, 0, 1, 0, 0, 0, 0, 0, 0)
    for (l in labels) {
      out += l.length
      l.forEach { out += it.code and 0xff }
    }
    out += listOf(0, 0, 12, 0, 1)
    return ByteArray(out.size) { out[it].toByte() }
  }

  private fun u8(b: ByteArray, i: Int): Int? = if (i in b.indices) b[i].toInt() and 0xff else null
  private fun u16(b: ByteArray, i: Int): Int? {
    val hi = u8(b, i) ?: return null
    val lo = u8(b, i + 1) ?: return null
    return (hi shl 8) or lo
  }

  private class Name(val name: String, val end: Int)

  private fun readName(b: ByteArray, start: Int): Name? {
    val labels = ArrayList<String>()
    var off = start
    var end = -1
    var jumps = 0
    while (true) {
      val len = u8(b, off) ?: return null
      if (len == 0) return Name(labels.joinToString("."), if (end < 0) off + 1 else end)
      if ((len and 0xc0) == 0xc0) {
        val low = u8(b, off + 1) ?: return null
        if (++jumps > 16) return null
        if (end < 0) end = off + 2
        off = ((len and 0x3f) shl 8) or low
      } else if (len > 63 || off + 1 + len > b.size) {
        return null
      } else {
        labels += String(CharArray(len) { (b[off + 1 + it].toInt() and 0xff).toChar() })
        off += 1 + len
      }
    }
  }

  /** The first PTR name in the reply without a trailing dot, or null for anything else (wrong id, error code, truncation, no PTR). */
  fun parsePtrAnswer(b: ByteArray, id: Int): String? {
    if (b.size < 12 || u16(b, 0) != id) return null
    val flags = u16(b, 2) ?: return null
    if ((flags and 0x8000) == 0 || (flags and 0xf) != 0) return null
    var off = 12
    repeat(u16(b, 4) ?: return null) {
      val q = readName(b, off) ?: return null
      if (q.end + 4 > b.size) return null
      off = q.end + 4
    }
    repeat(u16(b, 6) ?: return null) {
      val n = readName(b, off) ?: return null
      if (n.end + 10 > b.size) return null
      val data = n.end + 10
      val end = data + (u16(b, n.end + 8) ?: return null)
      if (end > b.size) return null
      if (u16(b, n.end) == 12) return readName(b, data)?.name?.takeIf { it.isNotEmpty() }
      off = end
    }
    return null
  }

  /** First label only, plain letters, digits, hyphen and underscore with at least one letter, at most [NAME_MAX]; anything else (markup, spaces, an address in disguise) is no name. */
  fun displayName(ptrName: String?): String? {
    val label = ptrName?.substringBefore('.') ?: return null
    if (!SAFE_LABEL.matches(label)) return null
    if (!LETTER.containsMatchIn(label) || ADDRESS_LIKE.containsMatchIn(label)) return null
    return label.take(NAME_MAX)
  }

  /** The safe name in the gateway's [reply] to the query built with [queryId], or null (no reply, wrong id, no name). */
  fun nameFrom(reply: ByteArray?): String? = reply?.let { displayName(parsePtrAnswer(it, queryId())) }
}
