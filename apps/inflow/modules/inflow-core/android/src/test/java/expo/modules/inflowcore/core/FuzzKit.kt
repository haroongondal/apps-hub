package expo.modules.inflowcore.core

import org.junit.Assert.fail
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.TimeoutException

/** A small, dependency-free random source (SplitMix64): the same seed gives the same inputs on every machine. */
class FuzzRng(seed: Long) {
  private var state = seed

  fun next(): Long {
    state += -0x61c8864680b583ebL
    var z = state
    z = (z xor (z ushr 30)) * -0x40a7b892e31b1a47L
    z = (z xor (z ushr 27)) * -0x6b2fb644ecceee15L
    return z xor (z ushr 31)
  }

  fun int(bound: Int): Int = if (bound <= 1) 0 else ((next() ushr 1) % bound).toInt()
  fun range(from: Int, to: Int): Int = from + int(to - from + 1)
  fun long(bound: Long): Long = if (bound <= 1) 0 else (next() ushr 1) % bound
  fun chance(percent: Int): Boolean = int(100) < percent
  fun <T> pick(list: List<T>): T = list[int(list.size)]
}

/**
 * Mutations of real fixtures (flip, cut, repeat, insert, splice) and the checks every parser fuzz shares. Inputs are deterministic, and
 * a failure prints the case number and the input with its invisible characters escaped, so it can be pasted into a regression test.
 */
object Fuzz {
  /** Characters that break parsers: controls, invisible marks, RTL overrides, a lone surrogate, emoji, Urdu and Arabic digits and separators. */
  val SPICE: List<String> = listOf(
    "\u0000", "\u0007", "\u001B", "\u007F", "\u0085", "\u200B", "\u200F", "\u202E", "\u2066", "\uFEFF", "\u00A0", "\u2009", "\u3000",
    "\u2011", "\u2212", "\r\n", "\r", "\n", "\t", "😀", "\uD800", "\uDC00", "۴", "٣", "٫", "٬", "۔", "،", "ک", "ك", "ي",
    "PKR", "Rs.", "A/C", "*", ",", ".", "-", ":", "#", "/", "<", ">", "&", ";", "&#0;", "&nbsp;", "OTP", "code", "کوڈ", "ہے", "is",
    " ", "  ", "0", "9", "1,500.00", "\u0301", "\u034F", "\uFFFD", "\uFFFF",
  )

  private fun randomChar(r: FuzzRng): String = when (r.int(4)) {
    0 -> (0x20 + r.int(0x5F)).toChar().toString()
    1 -> r.pick(SPICE)
    2 -> (0x600 + r.int(0x100)).toChar().toString()
    else -> r.int(0xD800).toChar().toString()
  }

  fun mutate(r: FuzzRng, seed: String, pool: List<String>, maxOps: Int = 4): String {
    var s = seed
    repeat(r.range(1, maxOps)) {
      val at = r.int(s.length + 1)
      s = when (r.int(9)) {
        0 -> if (s.isEmpty()) s else s.substring(0, at.coerceAtMost(s.length - 1)) + randomChar(r) + s.substring((at + 1).coerceAtMost(s.length))
        1 -> { val end = (at + r.range(1, 40)).coerceAtMost(s.length); s.removeRange(at, end) }
        2 -> { val end = (at + r.range(1, 30)).coerceAtMost(s.length); s.substring(0, end) + s.substring(at, end).repeat(r.range(1, 6)) + s.substring(end) }
        3, 4 -> s.substring(0, at) + randomChar(r) + s.substring(at)
        5 -> { val o = r.pick(pool); val cut = r.int(o.length + 1); s.substring(0, at) + o.substring(cut) }
        6 -> { val o = r.pick(pool); s.substring(0, at) + o.substring(0, r.int(o.length + 1)) + s.substring(at) }
        7 -> if (r.chance(50)) s.uppercase() else s.lowercase()
        else -> s.map { c -> if (c in '0'..'9' && r.chance(20)) ('0' + r.int(10)) else c }.joinToString("")
      }
    }
    return s
  }

  /** [count] mutated fixtures, preceded by the fixtures themselves. */
  fun mutants(seed: Long, fixtures: List<String>, count: Int): List<String> {
    val r = FuzzRng(seed)
    return fixtures + List(count) { mutate(r, r.pick(fixtures), fixtures) }
  }

  fun show(s: String, max: Int = 400): String {
    val cut = if (s.length > max) s.substring(0, max) + "…(${s.length} chars)" else s
    return buildString {
      for (c in cut) {
        if (c == '"' || c == '\\') append('\\').append(c)
        else if (c.code < 0x20 || c.code in 0x7F..0xA0 || Character.getType(c) == Character.FORMAT.toInt() || c.isSurrogate())
          append("\\u%04X".format(c.code))
        else append(c)
      }
    }
  }

  /**
   * Runs [check] on every input; fails on the first exception, broken invariant or input slower than [limitMs] (wall clock, generous:
   * the parsers take microseconds, so only runaway backtracking or a loop gets near it). Each input runs on a daemon thread, so a
   * runaway regex fails the test instead of hanging the run. Up to five failures are reported together.
   */
  fun <T> each(name: String, inputs: List<T>, limitMs: Long = 250, describe: (T) -> String = { show(it.toString()) }, check: (T) -> Unit) {
    // A deep stack: the JVM's regex recurses once per repeated group ("1,1,1,…", "a.a.a.…") and overflows near 3,000 characters, while
    // Android's regex (ICU) keeps its backtracking on the heap. The fuzz is about time and answers, not the JVM's stack.
    val pool = Executors.newSingleThreadExecutor { r -> Thread(null, r, "fuzz-$name", 512L shl 20).apply { isDaemon = true } }
    val failures = mutableListOf<String>()
    try {
      for ((i, input) in inputs.withIndex()) {
        val started = System.nanoTime()
        val job = pool.submit<Throwable?> { try { check(input); null } catch (e: Throwable) { e } }
        val error = try {
          job.get(limitMs * 20, TimeUnit.MILLISECONDS)
        } catch (e: TimeoutException) {
          failures += "$name case $i did not finish in ${limitMs * 20} ms\ninput: \"${describe(input)}\""
          break
        }
        val ms = (System.nanoTime() - started) / 1_000_000
        when {
          error is AssertionError -> failures += "$name case $i: ${error.message}\ninput: \"${describe(input)}\""
          error != null -> failures += "$name case $i threw ${error.javaClass.simpleName}: ${error.message}\ninput: \"${describe(input)}\""
          ms > limitMs -> failures += "$name case $i took $ms ms (limit $limitMs)\ninput: \"${describe(input)}\""
        }
        if (failures.size >= 5) break
      }
    } finally {
      pool.shutdownNow()
    }
    if (failures.isNotEmpty()) fail(failures.joinToString("\n\n"))
  }

  /** A shown text holds no control character but a line break or a tab, and no lone surrogate half. */
  fun shownClean(s: String): String? {
    for (i in s.indices) {
      val c = s[i]
      if (Character.isISOControl(c) && c != '\n' && c != '\t') return "control U+%04X at $i".format(c.code)
      if (c.isHighSurrogate() && (i + 1 >= s.length || !s[i + 1].isLowSurrogate())) return "lone high surrogate at $i"
      if (c.isLowSurrogate() && (i == 0 || !s[i - 1].isHighSurrogate())) return "lone low surrogate at $i"
    }
    return null
  }

  /** [s] as a charset decoder would give it: half of a surrogate pair becomes U+FFFD (no decoded mail or SMS holds one). */
  fun decoded(s: String): String = buildString {
    for (i in s.indices) {
      val c = s[i]
      val lone = (c.isHighSurrogate() && (i + 1 >= s.length || !s[i + 1].isLowSurrogate())) ||
        (c.isLowSurrogate() && (i == 0 || !s[i - 1].isHighSurrogate()))
      append(if (lone) '\uFFFD' else c)
    }
  }

  // Digit scripts a Pakistani phone shows: ASCII, Arabic-Indic, Urdu/Persian (extended), plus Devanagari and fullwidth.
  val DIGIT_ZEROS: List<Char> = listOf('0', '٠', '۰', '०', '０')

  fun digitsIn(zero: Char, ascii: String): String = ascii.map { if (it in '0'..'9') zero + (it - '0') else it }.joinToString("")

  /** A money figure for [minor] as a bank or a person writes it: western or lakh grouping or none, and 0, 1 or 2 decimals (when exact). */
  fun money(r: FuzzRng, minor: Long): String {
    val whole = (minor / 100).toString()
    val grouped = when (r.int(3)) {
      0 -> whole
      1 -> whole.reversed().chunked(3).joinToString(",").reversed()
      else -> if (whole.length <= 3) whole else whole.dropLast(3).reversed().chunked(2).joinToString(",").reversed() + "," + whole.takeLast(3)
    }
    val frac = minor % 100
    return when {
      frac == 0L && r.chance(50) -> grouped
      frac % 10 == 0L && r.chance(30) -> "$grouped.${frac / 10}"
      else -> "$grouped.%02d".format(frac)
    }
  }
}
