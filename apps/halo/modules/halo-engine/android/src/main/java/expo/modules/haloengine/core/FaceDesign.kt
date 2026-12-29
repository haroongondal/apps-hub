package expo.modules.haloengine.core

import kotlin.math.roundToInt
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.put

/** kind: time, date, battery or icons. x and w: of the page width, y: of its height, size: of its width. The last four are for text only. */
data class FacePart(
  val kind: String,
  val x: Double,
  val y: Double,
  val w: Double,
  val size: Double,
  val align: String = "center",
  val font: String = FaceDesign.FONTS[0],
  val weight: Int = 400,
  val colour: String = "#FFFFFF",
)

/** Where a page lands on a screen: page px times scale, plus left and top. */
class FacePlace(val scale: Float, val left: Float, val top: Float)

/**
 * The live parts of a face made in Design Editor, on a page of w x h px. The picture under them is the theme's photo file.
 * The format is packages/app-link-contract, "ADD_FACE and the face file"; settings.ts reads a stored design the same way, and both
 * run fixtures/face-design.cases.json.
 */
data class FaceDesign(val w: Int, val h: Int, val parts: List<FacePart>) {
  /**
   * The whole page, as big as the screen allows, in the middle; then larger by as much as it may drift (BurnIn), so that a picture without a black
   * edge never shows where it ends. Up to twice `drift` px at each edge can be off the screen. Picture, text and icon row all use this one place.
   */
  fun place(screenW: Float, screenH: Float, drift: Float): FacePlace {
    val k = minOf(screenW / w, screenH / h) * BurnIn.cover(screenW, screenH, drift)
    return FacePlace(k, (screenW - w * k) / 2f, (screenH - h * k) / 2f)
  }

  /** How many notification icons the row has room for; an icon takes CELL times its own width. */
  fun iconsThatFit(p: FacePart): Int = (p.w / (p.size * CELL)).toInt().coerceIn(1, 6)

  companion object {
    const val FACE = "design"
    const val MAX_PARTS = 8
    const val MAX_SIDE = 8000
    const val CELL = 38.0 / 28.0
    val FONTS = listOf("Atkinson Hyperlegible Next", "Jost", "Playfair Display", "Dancing Script")
    private val TEXT_KINDS = setOf("time", "date", "battery")
    private val HEX = Regex("^#[0-9a-fA-F]{6}$")

    /** Null without a page size or a usable part. Never throws. */
    fun decode(e: JsonElement?): FaceDesign? {
      val o = e as? JsonObject ?: return null
      val (w, h) = listOf("w", "h").map { o.number(it)?.takeIf { v -> v in 1.0..MAX_SIDE.toDouble() }?.roundToInt() ?: return null }
      val parts = (o["parts"] as? JsonArray).orEmpty().mapNotNull(::part).take(MAX_PARTS)
      return if (parts.isEmpty()) null else FaceDesign(w, h, parts)
    }

    private fun part(e: JsonElement): FacePart? {
      val o = e as? JsonObject ?: return null
      val kind = o.string("kind") ?: return null
      fun fraction(k: String, least: Double) = o.number(k)?.coerceIn(least, 1.0)
      val at = FacePart(kind, fraction("x", 0.0) ?: return null, fraction("y", 0.0) ?: return null, fraction("w", 0.02) ?: return null, fraction("size", 0.01) ?: return null)
      if (kind == "icons") return at
      if (kind !in TEXT_KINDS) return null
      return at.copy(
        align = o.string("align")?.takeIf { it == "left" || it == "right" } ?: at.align,
        font = o.string("font")?.takeIf { it in FONTS } ?: at.font,
        weight = if (o.number("weight") == 700.0) 700 else at.weight,
        colour = o.string("colour")?.takeIf { HEX.matches(it) }?.uppercase() ?: at.colour,
      )
    }

    fun encode(d: FaceDesign): JsonObject = buildJsonObject {
      put("w", d.w)
      put("h", d.h)
      put("parts", buildJsonArray {
        for (p in d.parts) add(buildJsonObject {
          put("kind", p.kind)
          put("x", p.x)
          put("y", p.y)
          put("w", p.w)
          put("size", p.size)
          if (p.kind == "icons") return@buildJsonObject
          put("align", p.align)
          put("font", p.font)
          put("weight", p.weight)
          put("colour", p.colour)
        })
      })
    }

    private fun JsonObject.string(k: String) = (this[k] as? JsonPrimitive)?.takeIf { it.isString }?.content
    private fun JsonObject.number(k: String) = (this[k] as? JsonPrimitive)?.takeIf { !it.isString }?.doubleOrNull?.takeIf { it.isFinite() }
  }
}
