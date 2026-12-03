package expo.modules.designmedia.core

// The decisions behind the baked title card (android/TitleCard.kt), kept pure for the JVM tests (W25 review 2 and nit).
object TitleCards {
  enum class Use { CACHED, BAKE_NOW, BAKE_LATER }

  /**
   * The preview is built on the UI thread (CompositionView.setPlan, an Expo prop setter), so it never bakes there: it uses a
   * card already in the cache, or asks for one in the background and shows the colour-matrix darken until it is ready. The
   * export bakes once, when it starts.
   */
  fun use(preview: Boolean, cached: Boolean): Use = when {
    cached -> Use.CACHED
    preview -> Use.BAKE_LATER
    else -> Use.BAKE_NOW
  }

  /**
   * What names a card in the cache. The words are part of it only when they are drawn into it (the safe retry): otherwise a
   * keystroke in the title field would make a new card for the same picture.
   */
  fun key(heroUri: String, from: ReelRect, width: Int, height: Int, title: ReelTitle, safe: Boolean, darken: Double): String {
    val words = if (safe) "|${title.text}|${title.sub}|${title.font}" else ""
    return "$heroUri|$from|${width}x$height$words|$safe|$darken"
  }

  enum class Background { HERO, PLAIN }

  /**
   * The hero photo blurred, as before. When the hero cannot be read: in the safe retry a plain dark card still carries the
   * words, so that retry never loses its title; otherwise no card (the reel keeps the sharp hero darkened by the matrix, with
   * the words as an overlay).
   */
  fun background(heroOk: Boolean, safe: Boolean): Background? = when {
    heroOk -> Background.HERO
    safe -> Background.PLAIN
    else -> null
  }

  /**
   * Puts a baked card in the cache (Wave 26 review nit). The preview's bake-later and an export's bake-now can bake the same
   * key at once; with one shared "<key>.tmp" the second write clobbered the first and its rename failed, so the export lost
   * its card. Each bake now writes its own temp file in the same folder, and a rename that fails because the other bake
   * already put the card there counts as done. The temp file never stays behind.
   */
  fun publish(
    target: java.io.File,
    write: (java.io.File) -> Unit,
    tempFor: (java.io.File) -> java.io.File = { t -> java.io.File.createTempFile("${t.nameWithoutExtension}-", ".tmp", t.parentFile) },
    rename: (from: java.io.File, to: java.io.File) -> Boolean = { a, b -> a.renameTo(b) },
  ): Boolean {
    val tmp = tempFor(target)
    try {
      write(tmp)
      return rename(tmp, target) || target.isFile
    } finally {
      if (tmp.exists()) tmp.delete()
    }
  }
}
