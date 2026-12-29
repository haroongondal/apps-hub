package expo.modules.haloengine.core

import expo.modules.haloengine.core.faces.ArcProgress
import expo.modules.haloengine.core.faces.BigDigits
import expo.modules.haloengine.core.faces.BigHour
import expo.modules.haloengine.core.faces.BinaryDots
import expo.modules.haloengine.core.faces.BookPage
import expo.modules.haloengine.core.faces.Handwritten
import expo.modules.haloengine.core.faces.MinimalLine
import expo.modules.haloengine.core.faces.MonthPage
import expo.modules.haloengine.core.faces.Moon
import expo.modules.haloengine.core.faces.Orbit
import expo.modules.haloengine.core.faces.RadioDial
import expo.modules.haloengine.core.faces.RingAnalog
import expo.modules.haloengine.core.faces.Stacked
import expo.modules.haloengine.core.faces.TallLines
import expo.modules.haloengine.core.faces.Vertical
import expo.modules.haloengine.core.faces.CalendarStrip
import expo.modules.haloengine.core.faces.Typewriter
import expo.modules.haloengine.core.faces.WordClock
import expo.modules.haloengine.core.faces.DesignFace
import expo.modules.haloengine.core.faces.DualTime
import expo.modules.haloengine.core.faces.NeonOutline
import expo.modules.haloengine.core.faces.SplitFlap

object Faces {
  /** Factories, one line per face. */
  val all: List<() -> Face> = listOf(
    ::BigDigits,
    ::RingAnalog,
    ::Stacked,
    ::MinimalLine,
    ::BigHour,
    ::Vertical,
    ::BinaryDots,
    ::Orbit,
    ::ArcProgress,
    ::WordClock,
    ::Typewriter,
    ::CalendarStrip,
    ::SplitFlap,
    ::DualTime,
    ::NeonOutline,
    ::Moon,
    ::BookPage,
    ::TallLines,
    ::Handwritten,
    ::MonthPage,
    ::RadioDial,
  )

  private val byId: Map<String, () -> Face> by lazy { all.associateBy { it().id } }

  /** The face of a theme: its design, which needs to know how many px it will drift, or the listed face it names. */
  fun of(theme: Theme, drift: Float): Face = theme.design?.takeIf { theme.face == FaceDesign.FACE }?.let { DesignFace(it, drift) } ?: create(theme.face)

  /** A fresh face for `id`; unknown ids get big-digits. */
  fun create(id: String): Face = (byId[id] ?: ::BigDigits)()
}
