package expo.modules.haloengine.core

/** One still frame of a light style for its picture: the same Pattern the edges run, on a small screen after three seconds of made-up music. */
object PatternSample {
  const val WIDTH = 300f
  const val HEIGHT = 400f
  private const val CORNER = 40f
  // Fast and loud, so styles that light one spot per beat, or little when it is quiet, still show what they do in a still picture.
  private const val BEAT_EVERY = 8
  private const val QUIETEST = 0.35f
  private const val FRAMES = 23 * BEAT_EVERY + 4
  private const val SEED = 0x4A10

  fun draw(id: String, colours: IntArray, out: DrawList) {
    val pattern = Patterns.create(id)
    val sound = SpectrumFrame(FloatArray(32), 0f, false)
    val path = EdgePath(WIDTH, HEIGHT, FloatArray(4) { CORNER }, FloatArray(4))
    val input = FrameInput(path, sound, 0L, 16L, PatternParams(), colours)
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
