package expo.modules.designmedia.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

// The Wave 25 review's title card findings (docs/handoffs/wave-26.md, "Wave 25 review fixes").
class TitleCardsTest {
  private val from = ReelRect(0.1, 0.1, 0.8, 0.8)
  private val title = ReelTitle("Party", "Saturday", "display", 2.5)

  // Review 2: the preview is built on the UI thread, so it never bakes there; the export bakes once.
  @Test fun thePreviewNeverBakesOnTheUiThread() {
    assertEquals(TitleCards.Use.BAKE_LATER, TitleCards.use(preview = true, cached = false))
    assertEquals(TitleCards.Use.CACHED, TitleCards.use(preview = true, cached = true))
    assertEquals(TitleCards.Use.BAKE_NOW, TitleCards.use(preview = false, cached = false))
    assertEquals(TitleCards.Use.CACHED, TitleCards.use(preview = false, cached = true))
  }

  // Review 2: the words are in the key only when they are baked in, so typing a title does not make a new card.
  @Test fun theWordsNameACardOnlyWhenTheyAreBakedIn() {
    val key = { t: ReelTitle, safe: Boolean -> TitleCards.key("content://p/1", from, 1080, 1920, t, safe, Reel.TITLE_DARKEN) }
    assertEquals(key(title, false), key(title.copy(text = "Part"), false))
    assertEquals(key(title, false), key(title.copy(sub = "", font = "serif"), false))
    assertNotEquals(key(title, true), key(title.copy(text = "Part"), true))
    assertNotEquals(key(title, true), key(title.copy(font = "serif"), true))
    assertNotEquals(key(title, false), key(title, true))
    assertNotEquals(key(title, false), TitleCards.key("content://p/2", from, 1080, 1920, title, false, Reel.TITLE_DARKEN))
    assertNotEquals(key(title, false), TitleCards.key("content://p/1", from, 1080, 1080, title, false, Reel.TITLE_DARKEN))
  }

  // Review nit: in the safe retry a card the hero cannot fill is still made (plain), so that retry keeps its title.
  @Test fun theSafeRetryKeepsItsTitleWhenTheHeroCannotBeRead() {
    assertEquals(TitleCards.Background.HERO, TitleCards.background(heroOk = true, safe = false))
    assertEquals(TitleCards.Background.HERO, TitleCards.background(heroOk = true, safe = true))
    assertEquals(TitleCards.Background.PLAIN, TitleCards.background(heroOk = false, safe = true))
    assertNull(TitleCards.background(heroOk = false, safe = false))
  }

  // The glue follows the decisions: ComposeBuilder bakes only on BAKE_NOW, the preview asks bakeLater, and the key is TitleCards'.
  @Test fun theGlueUsesTheDecisions() {
    val dir = moduleDir()
    val builder = File(dir, "src/main/java/expo/modules/designmedia/android/ComposeBuilder.kt").readText()
    val card = File(dir, "src/main/java/expo/modules/designmedia/android/TitleCard.kt").readText()
    val view = File(dir, "src/main/java/expo/modules/designmedia/android/CompositionView.kt").readText()
    assertEquals(1, Regex("TitleCard\\.bake\\(").findAll(builder).count())
    assertTrue(builder.contains("TitleCards.Use.BAKE_NOW -> TitleCard.bake(ctx, plan, r0)"))
    assertTrue(builder.contains("TitleCards.Use.BAKE_LATER -> { TitleCard.bakeLater("))
    assertTrue(card.contains("TitleCards.key(plan.clips[0].uri, shot.from, plan.width, plan.height, title, reel.safe, Reel.TITLE_DARKEN)"))
    assertFalse(card.contains("\${title.text}"))
    assertTrue(card.contains("TitleCards.background(small != null, reel.safe)"))
    assertTrue(view.contains("preview = true, ctx = context, onCardReady"))
  }

  // fixtures.dir is packages/media-core/fixtures; the module sits under apps/ from the same repository root.
  private fun moduleDir(): File {
    var root: File? = File(System.getProperty("fixtures.dir")).absoluteFile
    while (root != null && !File(root, "apps/design-editor-mobile").isDirectory) root = root.parentFile
    return File(root ?: error("repository root not found"), "apps/design-editor-mobile/modules/design-media/android")
  }

  // Wave 26 review nit: the preview's bake-later and an export's bake-now baking the same key at once.
  private fun withDir(block: (File) -> Unit) {
    val dir = kotlin.io.path.createTempDirectory("w27-title-card").toFile()
    try { block(dir) } finally { dir.deleteRecursively() }
  }

  /** A's write is still going when B bakes the same card from start to end (the interleave the reviewer found). */
  private fun interleave(target: File, tempFor: ((File) -> File)?): Pair<Boolean, Boolean> {
    var inner = false
    val bake: (File, (File) -> Unit) -> Boolean = { t, w -> if (tempFor == null) TitleCards.publish(t, w) else TitleCards.publish(t, w, tempFor) }
    val outer = bake(target) { tmp ->
      tmp.writeText("A part one")
      inner = bake(target) { it.writeText("B card") }
      tmp.appendText(", part two")
    }
    return outer to inner
  }

  // The old naming, kept here to show what went wrong: B renames A's half-written temp file away, so A's bake either fails
  // or (as here, where A writes again) publishes a card that is neither A's nor B's.
  @Test fun theOldSharedTempNameBreaksTheCardWhenTwoBakesRunAtOnce() = withDir { dir ->
    val target = File(dir, "key.jpg")
    interleave(target) { t -> File(t.parentFile, "${t.nameWithoutExtension}.tmp") }
    assertFalse(target.readText() in setOf("A part one, part two", "B card"))
  }

  @Test fun eachBakeHasItsOwnTempFileSoBothSucceedAndNoTempStays() = withDir { dir ->
    val target = File(dir, "key.jpg")
    val (outer, inner) = interleave(target, null)
    assertTrue(outer)
    assertTrue(inner)
    assertTrue(target.isFile)
    assertTrue(target.readText() == "A part one, part two" || target.readText() == "B card")
    assertEquals(listOf("key.jpg"), dir.list()!!.toList())
  }

  @Test fun aRenameOntoACardAlreadyThereCountsAsDoneAndAFailedOneDoesNot() = withDir { dir ->
    val target = File(dir, "key.jpg")
    assertFalse(TitleCards.publish(target, { it.writeText("x") }, rename = { _, _ -> false }))
    assertEquals(emptyList<String>(), dir.list()!!.toList())
    target.writeText("made by the other bake")
    assertTrue(TitleCards.publish(target, { it.writeText("x") }, rename = { _, _ -> false }))
    assertEquals(listOf("key.jpg"), dir.list()!!.toList())
    assertEquals("made by the other bake", target.readText())
  }

  @Test fun aWriteThatThrowsLeavesNoTempFile() = withDir { dir ->
    val target = File(dir, "key.jpg")
    runCatching { TitleCards.publish(target, { it.writeText("half"); error("disk full") }) }
    assertEquals(emptyList<String>(), dir.list()!!.toList())
  }
}
