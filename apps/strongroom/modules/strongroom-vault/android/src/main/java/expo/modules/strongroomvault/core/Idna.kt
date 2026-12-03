package expo.modules.strongroomvault.core

import java.math.BigInteger
import java.text.Normalizer

/**
 * The browser's host rules, so the phone reads a host exactly as the extension's `new URL()` does: the WHATWG URL standard's
 * domain to ASCII (UTS #46 non-transitional, CheckBidi and CheckJoiners on, CheckHyphens, STD3 rules and DNS length off), its
 * forbidden domain code points and its IPv4 parser for a host that ends in a number. Own code over the Unicode data in
 * idna-uts46.txt (taken from tr46 5.1.1, MIT); java.net.IDN is IDNA2003, which reads emoji, invalid punycode and numeric hosts
 * differently from every browser.
 */
internal object Idna {
  private const val MAPPED = 1
  private const val VALID = 2
  private const val DEVIATION = 6
  private const val IGNORED = 7

  /** Sorted, non-overlapping code point ranges, looked up by binary search. */
  private class Ranges(val starts: IntArray, val ends: IntArray) {
    operator fun contains(cp: Int): Boolean {
      var lo = 0
      var hi = starts.size - 1
      while (lo <= hi) {
        val mid = (lo + hi) ushr 1
        when {
          cp < starts[mid] -> hi = mid - 1
          cp > ends[mid] -> lo = mid + 1
          else -> return true
        }
      }
      return false
    }
  }

  private class Data(val starts: IntArray, val ends: IntArray, val status: IntArray, val mapping: Array<String>, val classes: Map<String, Ranges>) {
    /** The mapping table row holding [cp]: the table covers every code point. */
    fun row(cp: Int): Int {
      var lo = 0
      var hi = starts.size - 1
      while (lo <= hi) {
        val mid = (lo + hi) ushr 1
        when {
          cp < starts[mid] -> hi = mid - 1
          cp > ends[mid] -> lo = mid + 1
          else -> return mid
        }
      }
      error("code point ${cp.toString(16)} is missing from idna-uts46.txt")
    }

    fun cls(name: String) = classes[name] ?: error("class $name is missing from idna-uts46.txt")
  }

  private val data: Data by lazy {
    val text = Idna::class.java.getResourceAsStream("/idna-uts46.txt")?.use { it.readBytes().decodeToString() } ?: error("idna-uts46.txt is missing")
    val starts = ArrayList<Int>()
    val ends = ArrayList<Int>()
    val status = ArrayList<Int>()
    val mapping = ArrayList<String>()
    val classes = HashMap<String, Ranges>()
    for (line in text.lineSequence()) {
      val f = line.split(' ').filter { it.isNotEmpty() } // a row mapped to nothing ends in a space
      when (f.firstOrNull()) {
        "m" -> {
          starts += f[1].toInt(16)
          ends += f[2].toInt(16)
          status += f[3].toInt()
          mapping += buildString { for (h in f.drop(4)) appendCodePoint(h.toInt(16)) }
        }
        "c" -> {
          val pairs = f.drop(2).map { r -> r.split('-').let { it[0].toInt(16) to it[1].toInt(16) } }
          classes[f[1]] = Ranges(pairs.map { it.first }.toIntArray(), pairs.map { it.second }.toIntArray())
        }
      }
    }
    Data(starts.toIntArray(), ends.toIntArray(), status.toIntArray(), mapping.toTypedArray(), classes)
  }

  private fun String.cps(): IntArray = codePoints().toArray()

  private fun nonAscii(s: String) = s.any { it.code > 0x7F }

  /** The WHATWG host parser's result for a domain (no brackets, percent signs or URL delimiters in it): the ASCII host, or null. */
  fun host(domain: String): String? {
    val ascii = domainToAscii(domain) ?: return null
    if (ascii.isEmpty() || ascii.any { it in FORBIDDEN_DOMAIN || it.code <= 0x1F || it.code == 0x7F }) return null
    return if (endsInANumber(ascii)) ipv4(ascii) else ascii
  }

  private const val FORBIDDEN_DOMAIN = "\u0000\t\n\r #/:<>?@[\\]^|%"

  /** UTS #46 ToASCII with the URL standard's flags; null on any error. */
  fun domainToAscii(domain: String): String? {
    val d = data
    // 1. Map.
    val mapped = StringBuilder()
    for (cp in domain.cps()) {
      val row = d.row(cp)
      when (d.status[row]) {
        IGNORED -> {}
        MAPPED -> mapped.append(d.mapping[row])
        else -> mapped.appendCodePoint(cp) // valid, deviation (non-transitional) and disallowed (caught by validation)
      }
    }
    // 2. Normalize. 3. Break.
    val labels = Normalizer.normalize(mapped, Normalizer.Form.NFC).split('.').toMutableList()
    val bidi = isBidiDomain(labels)
    // 4. Convert and validate.
    var error = false
    for (i in labels.indices) {
      var label = labels[i]
      if (label.startsWith("xn--")) {
        if (nonAscii(label)) {
          error = true
          continue
        }
        val decoded = Punycode.decode(label.substring(4))
        if (decoded == null) {
          error = true
          continue
        }
        label = decoded
        labels[i] = label
        if (label.isEmpty() || !nonAscii(label)) error = true
      }
      if (error) continue
      if (!validLabel(label, bidi)) error = true
    }
    if (error) return null
    val out = labels.map { if (nonAscii(it)) "xn--" + (Punycode.encode(it) ?: return null) else it }
    return out.joinToString(".")
  }

  private fun isBidiDomain(labels: List<String>): Boolean {
    val domain = labels.joinToString(".") { if (it.startsWith("xn--")) Punycode.decode(it.substring(4)) ?: "" else it }
    val c = data.cls("bidiDomain")
    return domain.cps().any { it in c }
  }

  private fun validLabel(label: String, bidi: Boolean): Boolean {
    if (label.isEmpty()) return true
    if (Normalizer.normalize(label, Normalizer.Form.NFC) != label) return false
    if (label.startsWith("xn--")) return false // CheckHyphens off: a decoded label may not start like an encoded one
    if ('.' in label) return false
    val cps = label.cps()
    val d = data
    if (cps[0] in d.cls("combiningMarks")) return false
    for (cp in cps) {
      val s = d.status[d.row(cp)]
      if (s != VALID && s != DEVIATION) return false
    }
    // ContextJ (RFC 5892 appendix A), as tr46 applies it.
    val virama = d.cls("combiningClassVirama")
    var last = 0
    for (i in cps.indices) {
      val cp = cps[i]
      if (cp != 0x200C && cp != 0x200D) continue
      if (i > 0) {
        if (cps[i - 1] in virama) continue
        if (cp == 0x200C) {
          var next = -1
          for (j in i + 1 until cps.size) if (cps[j] == 0x200C) { next = j; break }
          val seg = cps.copyOfRange(last, if (next < 0) cps.size else next)
          if (validZwnj(seg)) {
            last = i + 1
            continue
          }
        }
      }
      return false
    }
    if (bidi) {
      val first = cps[0]
      val rtl = when {
        first in d.cls("bidiS1LTR") -> false
        first in d.cls("bidiS1RTL") -> true
        else -> return false
      }
      if (rtl) {
        if (!cps.all { it in d.cls("bidiS2") }) return false
        if (!endsWith(cps, d.cls("bidiS30"), d.cls("bidiS31"))) return false
        if (cps.any { it in d.cls("bidiS4EN") } && cps.any { it in d.cls("bidiS4AN") }) return false
      } else {
        if (!cps.all { it in d.cls("bidiS5") }) return false
        if (!endsWith(cps, d.cls("bidiS60"), d.cls("bidiS61"))) return false
      }
    }
    return true
  }

  /** The regex `A B* $` found somewhere: some code point in [a] followed only by code points in [b] to the end. */
  private fun endsWith(cps: IntArray, a: Ranges, b: Ranges): Boolean {
    var i = cps.size - 1
    while (true) {
      if (i < 0) return false
      if (cps[i] in a) return true
      if (cps[i] !in b) return false
      i--
    }
  }

  /** tr46's validZWNJ, `C0 C1* U+200C C2* C3`, found anywhere in [seg]. */
  private fun validZwnj(seg: IntArray): Boolean {
    val d = data
    val c0 = d.cls("validZWNJ0")
    val c1 = d.cls("validZWNJ1")
    val c2 = d.cls("validZWNJ2")
    val c3 = d.cls("validZWNJ3")
    for (j in seg.indices) {
      if (seg[j] != 0x200C) continue
      var before = false
      var i = j - 1
      while (i >= 0) {
        if (seg[i] in c0) { before = true; break }
        if (seg[i] !in c1) break
        i--
      }
      if (!before) continue
      var k = j + 1
      while (k < seg.size) {
        if (seg[k] in c3) return true
        if (seg[k] !in c2) break
        k++
      }
    }
    return false
  }

  // --- the URL standard's IPv4 host ------------------------------------------------------------

  private fun endsInANumber(host: String): Boolean {
    val parts = host.split('.').toMutableList()
    if (parts.last().isEmpty()) {
      if (parts.size == 1) return false
      parts.removeAt(parts.size - 1)
    }
    val last = parts.last()
    if (last.isNotEmpty() && last.all { it in '0'..'9' }) return true
    return ipv4Number(last) != null
  }

  private fun ipv4Number(text: String): BigInteger? {
    if (text.isEmpty()) return null
    var s = text
    var radix = 10
    if (s.length >= 2 && (s.startsWith("0x") || s.startsWith("0X"))) {
      s = s.substring(2)
      radix = 16
    } else if (s.length >= 2 && s.startsWith("0")) {
      s = s.substring(1)
      radix = 8
    }
    if (s.isEmpty()) return BigInteger.ZERO
    val digits = when (radix) {
      10 -> "0123456789"
      8 -> "01234567"
      else -> "0123456789abcdefABCDEF"
    }
    if (s.any { it !in digits }) return null
    return BigInteger(s, radix)
  }

  /** The URL standard's IPv4 parser and serializer; null where it fails. */
  private fun ipv4(host: String): String? {
    val parts = host.split('.').toMutableList()
    if (parts.last().isEmpty() && parts.size > 1) parts.removeAt(parts.size - 1)
    if (parts.size > 4) return null
    val numbers = parts.map { ipv4Number(it) ?: return null }
    val b256 = BigInteger.valueOf(256)
    if (numbers.dropLast(1).any { it > BigInteger.valueOf(255) }) return null
    if (numbers.last() >= b256.pow(5 - numbers.size)) return null
    var ipv4 = numbers.last()
    for ((i, n) in numbers.dropLast(1).withIndex()) ipv4 += n * b256.pow(3 - i)
    val v = ipv4.toLong()
    return (3 downTo 0).joinToString(".") { ((v shr (it * 8)) and 0xFF).toString() }
  }
}

/** RFC 3492 Punycode, as punycode.js (what tr46 uses) reads and writes it; null where punycode.js throws. */
internal object Punycode {
  private const val BASE = 36
  private const val T_MIN = 1
  private const val T_MAX = 26
  private const val SKEW = 38
  private const val DAMP = 700
  private const val MAX_INT = 2147483647L

  private fun adapt(d: Long, numPoints: Int, first: Boolean): Long {
    var delta = if (first) d / DAMP else d shr 1
    delta += delta / numPoints
    var k = 0L
    while (delta > ((BASE - T_MIN) * T_MAX) shr 1) {
      delta /= (BASE - T_MIN)
      k += BASE
    }
    return k + (BASE - T_MIN + 1) * delta / (delta + SKEW)
  }

  private fun digit(c: Char): Int = when (c) {
    in '0'..'9' -> c - '0' + 26
    in 'A'..'Z' -> c - 'A'
    in 'a'..'z' -> c - 'a'
    else -> BASE
  }

  private fun t(k: Long, bias: Long): Long = if (k <= bias) T_MIN.toLong() else if (k >= bias + T_MAX) T_MAX.toLong() else k - bias

  fun decode(input: String): String? {
    val output = ArrayList<Int>()
    var i = 0L
    var n = 128L
    var bias = 72L
    val basic = input.lastIndexOf('-').coerceAtLeast(0)
    for (j in 0 until basic) {
      if (input[j].code >= 0x80) return null
      output += input[j].code
    }
    var index = if (basic > 0) basic + 1 else 0
    while (index < input.length) {
      val oldi = i
      var w = 1L
      var k = BASE.toLong()
      while (true) {
        if (index >= input.length) return null
        val dg = digit(input[index++])
        if (dg >= BASE) return null
        if (dg > (MAX_INT - i) / w) return null
        i += dg * w
        val tk = t(k, bias)
        if (dg < tk) break
        val baseMinusT = BASE - tk
        if (w > MAX_INT / baseMinusT) return null
        w *= baseMinusT
        k += BASE
      }
      val out = output.size + 1
      bias = adapt(i - oldi, out, oldi == 0L)
      if (i / out > MAX_INT - n) return null
      n += i / out
      i %= out
      output.add(i.toInt(), n.toInt())
      i++
    }
    if (output.any { it > 0x10FFFF }) return null
    return buildString { for (cp in output) appendCodePoint(cp) }
  }

  fun encode(text: String): String? {
    val input = text.codePoints().toArray()
    var n = 128L
    var delta = 0L
    var bias = 72L
    val output = StringBuilder()
    for (cp in input) if (cp < 0x80) output.append(cp.toChar())
    val basicLength = output.length
    var handled = basicLength
    if (basicLength > 0) output.append('-')
    while (handled < input.size) {
      var m = MAX_INT
      for (cp in input) if (cp >= n && cp < m) m = cp.toLong()
      val handledPlusOne = handled + 1
      if (m - n > (MAX_INT - delta) / handledPlusOne) return null
      delta += (m - n) * handledPlusOne
      n = m
      for (cp in input) {
        if (cp < n && ++delta > MAX_INT) return null
        if (cp.toLong() == n) {
          var q = delta
          var k = BASE.toLong()
          while (true) {
            val tk = t(k, bias)
            if (q < tk) break
            val qMinusT = q - tk
            val baseMinusT = BASE - tk
            output.append(basic(tk + qMinusT % baseMinusT))
            q = qMinusT / baseMinusT
            k += BASE
          }
          output.append(basic(q))
          bias = adapt(delta, handledPlusOne, handled == basicLength)
          delta = 0
          handled++
        }
      }
      delta++
      n++
    }
    return output.toString()
  }

  private fun basic(d: Long): Char = if (d < 26) ('a' + d.toInt()) else ('0' + (d.toInt() - 26))
}
