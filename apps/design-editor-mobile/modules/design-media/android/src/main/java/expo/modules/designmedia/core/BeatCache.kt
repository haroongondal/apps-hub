package expo.modules.designmedia.core

import java.security.MessageDigest
import java.util.Locale

// Songs whose beats were found, in files/reel-beats.txt, so a song is decoded once: one line per song, newest last, keyed
// by a hash of its address, size and modified time (the address itself is not kept), then "none" (no sound, or too short)
// or "bpm downbeat confidence bestStartS beat,beat,...". The file is the app's own but is read as untrusted: a bad line is
// skipped, and only the last MAX songs are kept.
object BeatCache {
  const val MAX = 40
  private val KEY = Regex("^[0-9a-f]{32}$")

  fun key(uri: String, size: Long, modified: Long): String =
    MessageDigest.getInstance("SHA-256").digest("$uri|$size|$modified".toByteArray()).joinToString("") { "%02x".format(it) }.take(32)

  fun encode(rows: LinkedHashMap<String, BeatGrid?>): String = buildString {
    for ((k, g) in rows.entries.toList().takeLast(MAX)) {
      append(k).append(' ')
      if (g == null) append("none")
      else {
        append(f(g.bpm)).append(' ').append(g.downbeat).append(' ').append(f(g.confidence)).append(' ').append(f(g.bestStartS)).append(' ')
        append(if (g.beats.isEmpty()) "-" else g.beats.joinToString(",") { f(it) })
      }
      append('\n')
    }
  }

  private fun f(v: Double) = "%.3f".format(Locale.ROOT, v)

  fun decode(text: String?): LinkedHashMap<String, BeatGrid?> {
    val out = LinkedHashMap<String, BeatGrid?>()
    if (text == null) return out
    for (line in text.lineSequence().take(4 * MAX)) {
      val p = line.trim().split(' ')
      if (p.isEmpty() || !KEY.matches(p[0])) continue
      if (p.size == 2 && p[1] == "none") { out.remove(p[0]); out[p[0]] = null; continue }
      if (p.size != 6) continue
      val bpm = p[1].toDoubleOrNull()?.takeIf { it.isFinite() && it in 30.0..300.0 } ?: continue
      val down = p[2].toIntOrNull()?.takeIf { it in 0..3 } ?: continue
      val conf = p[3].toDoubleOrNull()?.takeIf { it.isFinite() && it in 0.0..1.0 } ?: continue
      val best = p[4].toDoubleOrNull()?.takeIf { it.isFinite() && it >= 0 } ?: continue
      val beats = if (p[5] == "-") DoubleArray(0) else p[5].split(',').map { it.toDoubleOrNull() ?: Double.NaN }.toDoubleArray()
      if (beats.size > Beats.MAX_BEATS || beats.any { !it.isFinite() || it < 0 } || (1 until beats.size).any { beats[it] <= beats[it - 1] }) continue
      out.remove(p[0])
      out[p[0]] = BeatGrid(bpm, beats, down, conf, best)
    }
    return out
  }

  // Puts a song last (the newest) and keeps the last MAX.
  fun put(rows: LinkedHashMap<String, BeatGrid?>, key: String, grid: BeatGrid?): LinkedHashMap<String, BeatGrid?> {
    rows.remove(key)
    rows[key] = grid
    while (rows.size > MAX) rows.remove(rows.keys.first())
    return rows
  }
}
