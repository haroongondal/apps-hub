package expo.modules.strongroomvault.core

import java.util.Random

/** Seeded mutators for the fuzz tests: the same seed always gives the same inputs, so a failure reproduces. */
internal class FuzzKit(seed: Long) {
  val r = Random(seed)

  fun int(n: Int) = r.nextInt(n)

  fun chance(p: Double) = r.nextDouble() < p

  fun <T> pick(xs: List<T>): T = xs[r.nextInt(xs.size)]

  fun bytes(n: Int) = ByteArray(n).also { r.nextBytes(it) }

  /** A string from separators, quotes, controls, RTL, Urdu, Arabic, emoji, a lone surrogate, a BOM and plain ASCII. */
  fun junk(max: Int = 12): String = buildString { repeat(int(max)) { append(if (chance(0.5)) pick(NASTY) else (32 + int(95)).toChar().toString()) } }

  /** One mutation of a string: replace, cut, truncate, repeat, insert or splice with [other]. */
  fun mutate(s: String, other: String = ""): String {
    val at = int(s.length + 1)
    return when (int(6)) {
      0 -> s.take(at) + (if (chance(0.5)) pick(NASTY) else int(0x80).toChar().toString()) + s.drop(at + 1)
      1 -> s.take(at) + s.drop(at + int(8) + 1)
      2 -> s.take(at)
      3 -> s.take(at) + s.substring(at, minOf(s.length, at + int(16))).repeat(2 + int(3)) + s.drop(at)
      4 -> s.take(at) + junk(4) + s.drop(at)
      else -> s.take(at) + other.drop(int(other.length + 1))
    }
  }

  /** One mutation of bytes: flip a bit, cut, truncate, extend or repeat. Always a new array. */
  fun mutate(b: ByteArray): ByteArray {
    val at = int(b.size + 1)
    return when (int(5)) {
      0 -> b.copyOf().also { if (it.isNotEmpty()) { val i = minOf(at, it.size - 1); it[i] = (it[i].toInt() xor (1 shl int(8))).toByte() } }
      1 -> b.copyOfRange(0, at) + b.copyOfRange(minOf(b.size, at + 1 + int(4)), b.size)
      2 -> b.copyOfRange(0, at)
      3 -> b + bytes(1 + int(8))
      else -> b.copyOfRange(0, at) + b.copyOfRange(at, minOf(b.size, at + 1 + int(8))) + b.copyOfRange(at, b.size)
    }
  }

  companion object {
    val NASTY = listOf(
      ",", "\"", "\r", "\n", "\r\n", "%", "%2", "%zz", "%41", "%3A", "%+1", "%-1", "%٤١", "%ＡＢ", "=", "&", "?", ":", "/", "@",
      " ", "\t", " ", "‮", "‏", "\u0000", "\u0007", "﻿", "\uD800", "\uDC00", "اردو", "گوگل", "مثال", "😀", "👨‍👩‍👧", "é", "é",
    )

    /** Runs [f] and fails when one input takes longer than [ms], so a slow path is a failure, not a hang. */
    fun <T> timed(ms: Long, what: () -> String, f: () -> T): T {
      val t0 = System.nanoTime()
      val out = f()
      val took = (System.nanoTime() - t0) / 1_000_000
      if (took > ms) throw AssertionError("took $took ms (limit $ms) for ${what()}")
      return out
    }
  }
}
