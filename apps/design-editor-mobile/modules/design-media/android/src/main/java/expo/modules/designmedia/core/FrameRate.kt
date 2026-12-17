package expo.modules.designmedia.core

import kotlin.math.roundToInt

// Slow-motion phones record up to 960 frames a second; anything above this is a broken header.
private const val MAX_FPS = 1000

// Android reports a video's frame rate as an Int, a Float or text ("29.97", "30000/1001"). Rounds to whole frames
// (29.97 is 30); a value that is missing, unreadable, under one frame a second or absurdly high gives the default.
fun frameRateOf(value: Any?, default: Int? = null): Int? {
  val fps = when (value) {
    is Int -> value.toDouble()
    is Long -> value.toDouble()
    is Float -> value.toDouble()
    is Double -> value
    is String -> parseRate(value.trim())
    else -> null
  } ?: return default
  if (!fps.isFinite() || fps < 1.0 || fps > MAX_FPS) return default
  return fps.roundToInt()
}

private fun parseRate(text: String): Double? {
  val parts = text.split('/')
  return when (parts.size) {
    1 -> parts[0].toDoubleOrNull()
    2 -> {
      val num = parts[0].toDoubleOrNull()
      val den = parts[1].toDoubleOrNull()
      if (num == null || den == null || den <= 0.0) null else num / den
    }
    else -> null
  }
}
