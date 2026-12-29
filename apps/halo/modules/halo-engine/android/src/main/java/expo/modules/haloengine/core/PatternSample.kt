package expo.modules.haloengine.core

/** One still frame of a light style for its picture or for a theme's: the same Pattern the edges run, on a small screen after three seconds of made-up music. */
object PatternSample {
  const val WIDTH = 300f
  const val HEIGHT = 400f
  private const val CORNER = 40f
  // Fast and loud, so styles that light one spot per beat, or little when it is quiet, still show what they do in a still picture.
  private const val BEAT_EVERY = 8
  private const val QUIETEST = 0.35f
  private const val FRAMES = 23 * BEAT_EVERY + 4
  private const val SEED = 0x4A10

  /**
   * WIDTH wide and `height` high; thicknessPx is the line's width on that scale. Without `music` it is the always-on screen after so many seconds:
   * quieter, and nothing that only a beat brings.
   */
  fun draw(id: String, colours: IntArray, out: DrawList, height: Float = HEIGHT, thicknessPx: Float = PatternParams().thicknessPx, music: Boolean = true, seconds: Int = 5) {
    val pattern = Patterns.create(id)
    val sound = SpectrumFrame(FloatArray(32), 0f, false)
    val path = EdgePath(WIDTH, height, FloatArray(4) { CORNER }, FloatArray(4))
    val input = FrameInput(path, sound, 0L, 16L, PatternParams(thicknessPx = thicknessPx), colours)
    if (!music) {
      input.dtMs = AodScreen.EDGE_FRAME_MS
      for (i in 1..seconds * 1000L / input.dtMs) {
        input.timeMs = i * input.dtMs
        RandomMotion.alwaysOn(sound, input.timeMs)
        out.clear()
        pattern.draw(input, out)
      }
      return
    }
    for (i in 1..FRAMES) {
      input.timeMs = i * 16L
      RandomMotion.fill(sound.bands, input.timeMs, SEED)
      for (b in sound.bands.indices) sound.bands[b] = QUIETEST + (1f - QUIETEST) * sound.bands[b]
      sound.level = sound.bands.average().toFloat()
      sound.beat = i % BEAT_EVERY == 0
      out.clear()
      pattern.draw(input, out)
    }
  }
}
