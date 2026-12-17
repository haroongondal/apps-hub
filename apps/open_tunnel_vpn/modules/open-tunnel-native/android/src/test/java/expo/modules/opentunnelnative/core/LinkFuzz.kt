package expo.modules.opentunnelnative.core

import kotlin.random.Random

/**
 * Wave 16 fuzz kit for rows from other apps (the same file in each module that reads them; only the package line differs):
 * nasty values and row mutations from a fixed seed, so a failure is the same on every run. The TS twin is
 * packages/app-link-contract/src/__tests__/fuzz.ts.
 */
internal object LinkFuzz {
  val TEXT: List<String> = listOf(
    "", " ", "\u0000", "a\u0000b", "\r\n\t", "\u001b[31mred", "Bill‮fdp.exe", "⁦hidden⁩", "​‌‍﻿",
    "  ", "tag󠁁󠁿", "­؜᠎⁪￹", "\uD800", "\uDC00x", "x\uD83D",
    "😀👍🏽", "عید مبارک", "a".repeat(70_000), "null", "1",
  )
  val VALUES: List<Any?> = listOf(
    null, true, false, 0L, 1L, -1L, 2L, 0, 1, 1.0, 1.5, -0.0, Double.NaN, Double.POSITIVE_INFINITY, Double.NEGATIVE_INFINITY,
    9007199254740991L, 9007199254740992L, -9007199254740992L, Long.MAX_VALUE, Long.MIN_VALUE, 9.007199254740992E15, 1e300, 1.0f,
    ByteArray(3), listOf(1L), mapOf("a" to 1L),
  ) + TEXT
  val UNSAFE = Regex("[\\p{Cc}\\p{Cf}\\p{Cs}\\u2028\\u2029]")
  private const val FORMAT = "​‌‍‎‏‪‮⁦⁩﻿؜  ­⁠⁪￹"

  fun text(r: Random, n: Int): String = buildString {
    repeat(n) {
      when (r.nextInt(9)) {
        0 -> append((0x20 + r.nextInt(95)).toChar())
        1 -> append(r.nextInt(0x20).toChar())
        2 -> append((0x7F + r.nextInt(0x21)).toChar())
        3 -> append(FORMAT[r.nextInt(FORMAT.length)])
        4 -> append((0xD800 + r.nextInt(0x800)).toChar())
        5 -> appendCodePoint(0xE0000 + r.nextInt(0x80))
        6 -> append((0x600 + r.nextInt(0x100)).toChar())
        7 -> appendCodePoint(0x1F300 + r.nextInt(0x300))
        else -> append(' ')
      }
    }
  }

  fun value(r: Random): Any? = if (r.nextInt(7) == 0) text(r, r.nextInt(80)) else VALUES[r.nextInt(VALUES.size)]

  /** One change to a row: a value of another type, a lost, extra or renamed column, or nasty text added to a column. */
  fun row(r: Random, row: Map<String, Any?>): Map<String, Any?> {
    val out = LinkedHashMap(row)
    val keys = row.keys.toList()
    if (keys.isEmpty()) return out
    when (r.nextInt(7)) {
      0 -> out[keys.random(r)] = value(r)
      1 -> out.remove(keys.random(r))
      2 -> out[listOf("extra", "", "ID", "id ", "\u0000").random(r)] = value(r)
      3 -> keys.random(r).let { k -> out[k.uppercase()] = out.remove(k) }
      4 -> keys.random(r).let { k -> out[k] = (out[k] as? String ?: "") + TEXT.random(r) + text(r, r.nextInt(10)) }
      5 -> keys.forEach { k -> if (r.nextBoolean()) out[k] = value(r) }
      else -> Unit
    }
    return out
  }

  /** A mutated list: some rows changed, rows repeated past any cap, cut, emptied or spliced in from [other]. */
  fun rows(r: Random, rows: List<Map<String, Any?>>, other: List<Map<String, Any?>> = emptyList()): List<Map<String, Any?>> {
    var out = rows.map { if (r.nextInt(5) < 2) row(r, it) else it }
    when (r.nextInt(6)) {
      0 -> if (rows.isNotEmpty()) out = out + List(1 + r.nextInt(800)) { rows.random(r) }
      1 -> out = out.take(r.nextInt(out.size + 1))
      2 -> out = out + other
      3 -> out = if (r.nextBoolean()) emptyList() else out.reversed()
      else -> Unit
    }
    return out
  }

  /** Runs [n] cases from [seed]; a failure names the case and seed, and a case slower than [maxMs] fails. */
  fun cases(seed: Int, n: Int, maxMs: Long = 2_000, each: (Random, Int) -> Unit) {
    val r = Random(seed)
    for (i in 0 until n) {
      val start = System.nanoTime()
      try {
        each(r, i)
      } catch (e: Throwable) {
        throw AssertionError("fuzz case $i (seed $seed) failed: $e", e)
      }
      val ms = (System.nanoTime() - start) / 1_000_000
      if (ms > maxMs) throw AssertionError("fuzz case $i (seed $seed) took $ms ms")
    }
  }

  fun safe(s: String): Boolean = !UNSAFE.containsMatchIn(s)
}
