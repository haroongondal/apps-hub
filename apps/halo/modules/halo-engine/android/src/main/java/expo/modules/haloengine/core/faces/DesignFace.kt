package expo.modules.haloengine.core.faces

import expo.modules.haloengine.core.DrawList
import expo.modules.haloengine.core.Face
import expo.modules.haloengine.core.FaceDesign
import expo.modules.haloengine.core.FaceInput
import expo.modules.haloengine.core.FacePart
import expo.modules.haloengine.core.timeText

/** The time, date and battery of a face made in Design Editor, each where the person put it. Not in Faces.all: it needs a theme's design (Faces.of). */
class DesignFace(private val design: FaceDesign, private val drift: Float) : Face {
  override val id = FaceDesign.FACE
  override val name = "Made in Design Editor"
  override val supportsSeconds = false
  override val fullBleed = true

  override fun draw(input: FaceInput, out: DrawList) {
    val at = design.place(input.right - input.left, input.bottom - input.top, drift)
    val across = design.w * at.scale
    for (p in design.parts) {
      val text = when (p.kind) {
        "time" -> timeText(input.hour, input.minute, input.options.h24)
        "date" -> input.dateText
        "battery" -> if (input.batteryPct >= 0) "${input.batteryPct}%" else ""
        else -> ""
      }
      out.text(
        input.left + at.left + (p.x * across).toFloat(), input.top + at.top + (p.y * design.h * at.scale).toFloat(), (p.size * across).toFloat(), text,
        0xFF000000.toInt() or p.colour.drop(1).toInt(16), font(p), ALIGN[p.align] ?: DrawList.CENTRE, fitPx = (p.w * across).toFloat(),
      )
    }
  }

  companion object {
    private val ALIGN = mapOf("left" to DrawList.LEFT, "right" to DrawList.RIGHT)

    /** The DrawList font for a part; the bold of each family is the next one. */
    fun font(p: FacePart): Int = when (p.font) {
      "Jost" -> DrawList.JOST + p.bold
      "Playfair Display" -> DrawList.PLAYFAIR + p.bold
      "Dancing Script" -> DrawList.DANCING + p.bold
      else -> if (p.bold == 1) DrawList.NEXT_BOLD else DrawList.REGULAR
    }

    private val FacePart.bold get() = if (weight == 700) 1 else 0
  }
}
