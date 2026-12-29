package expo.modules.haloengine.core

import java.io.File

/**
 * Paints DrawLists into pixels the way OpPainter does, with the app's own fonts, so a test can measure what is lit. Java2D does the drawing; it is in every
 * JVM that runs these tests, but the Android compile classpath hides java.awt, so it is reached by reflection.
 */
class Raster(val w: Int, val h: Int, background: Int = 0xFF000000.toInt()) {
  val image: Any = cls("java.awt.image.BufferedImage").getConstructor(INT, INT, INT).newInstance(w, h, 1) // TYPE_INT_RGB
  private val g = image.javaClass.getMethod("createGraphics").invoke(image)

  init {
    val hints = cls("java.awt.RenderingHints")
    for ((k, v) in listOf("KEY_ANTIALIASING" to "VALUE_ANTIALIAS_ON", "KEY_TEXT_ANTIALIASING" to "VALUE_TEXT_ANTIALIAS_ON", "KEY_FRACTIONALMETRICS" to "VALUE_FRACTIONALMETRICS_ON", "KEY_STROKE_CONTROL" to "VALUE_STROKE_PURE")) {
      GRAPHICS.getMethod("setRenderingHint", cls("java.awt.RenderingHints\$Key"), Any::class.java).invoke(g, hints.getField(k).get(null), hints.getField(v).get(null))
    }
    colour(background)
    GRAPHICS.getMethod("fillRect", INT, INT, INT, INT).invoke(g, 0, 0, w, h)
  }

  /** The list's px times k, moved by dx, dy. */
  fun draw(list: DrawList, k: Float = 1f, dx: Float = 0f, dy: Float = 0f) {
    for (i in 0 until list.opCount) {
      colour(list.color[i])
      val at = list.start[i]
      fun x(n: Int) = (list.points[at + 2 * n] * k + dx).toDouble()
      fun y(n: Int) = (list.points[at + 2 * n + 1] * k + dy).toDouble()
      when (list.kind[i]) {
        DrawList.DOT -> fill(cls("java.awt.geom.Ellipse2D\$Double").getConstructor(D, D, D, D).newInstance(x(0) - list.size[i] * k, y(0) - list.size[i] * k, 2.0 * list.size[i] * k, 2.0 * list.size[i] * k))
        DrawList.TEXT -> {
          var px = list.size[i] * k
          val text = list.text[i]!!
          if (list.fit[i] > 0f) width(text.replace(Regex("[0-9]"), "0"), list.font[i], px).let { if (it > list.fit[i] * k) px *= (list.fit[i] * k / it).toFloat() }
          val left = x(0) - width(text, list.font[i], px) * list.align[i] / 2
          GRAPHICS.getMethod("setFont", FONT).invoke(g, font(list.font[i], px))
          GRAPHICS.getMethod("drawString", String::class.java, F, F).invoke(g, text, left.toFloat(), y(0).toFloat())
        }
        else -> {
          val path = cls("java.awt.geom.Path2D\$Double").getConstructor().newInstance()
          path.javaClass.getMethod("moveTo", D, D).invoke(path, x(0), y(0))
          for (n in 1 until list.count[i]) path.javaClass.getMethod("lineTo", D, D).invoke(path, x(n), y(n))
          if (list.closed[i]) path.javaClass.getMethod("closePath").invoke(path)
          // Flat ends and round joins, as OpPainter's stroke.
          val stroke = cls("java.awt.BasicStroke").getConstructor(F, INT, INT).newInstance(list.size[i] * k, 0, 1)
          fill(stroke.javaClass.getMethod("createStrokedShape", SHAPE).invoke(stroke, path))
        }
      }
    }
  }

  val pixels: IntArray get() = image.javaClass.getMethod("getRGB", INT, INT, INT, INT, IntArray::class.java, INT, INT).invoke(image, 0, 0, w, h, null, 0, w) as IntArray

  fun save(file: File) {
    cls("javax.imageio.ImageIO").getMethod("write", cls("java.awt.image.RenderedImage"), String::class.java, File::class.java).invoke(null, image, "png", file)
  }

  private fun fill(shape: Any?) = GRAPHICS.getMethod("fill", SHAPE).invoke(g, shape)

  private fun colour(argb: Int) =
    GRAPHICS.getMethod("setColor", cls("java.awt.Color")).invoke(g, cls("java.awt.Color").getConstructor(INT, Boolean::class.java).newInstance(argb, true))

  companion object {
    /** As the editor counts it (live-parts.js): what is nearly black gives no light worth counting. */
    fun isLit(rgb: Int) = maxOf(rgb shr 16 and 0xFF, rgb shr 8 and 0xFF, rgb and 0xFF) >= 24

    private val INT = Int::class.java
    private val F = Float::class.java
    private val D = Double::class.java

    init {
      System.setProperty("java.awt.headless", "true")
    }

    private fun cls(name: String): Class<*> = Class.forName(name)
    private val GRAPHICS = cls("java.awt.Graphics2D")
    private val SHAPE = cls("java.awt.Shape")
    private val FONT = cls("java.awt.Font")
    private val fonts = DrawList.FONT_FILES.map { f -> FONT.getMethod("createFont", INT, File::class.java).invoke(null, 0, File("src/main/assets/fonts/$f")) }
    private val metrics = cls("java.awt.font.FontRenderContext").getConstructor(cls("java.awt.geom.AffineTransform"), Boolean::class.java, Boolean::class.java).newInstance(null, true, true)

    private fun font(i: Int, px: Float) = FONT.getMethod("deriveFont", F).invoke(fonts[i], px)

    /** What Paint.measureText gives on the phone: the sum of the advances. */
    fun width(text: String, font: Int, px: Float): Double {
      val box = FONT.getMethod("getStringBounds", String::class.java, metrics.javaClass).invoke(font(font, px), text, metrics)
      return cls("java.awt.geom.RectangularShape").getMethod("getWidth").invoke(box) as Double
    }
  }
}
