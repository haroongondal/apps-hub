package expo.modules.homewidget.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class WidgetLayoutTest {
  private fun plan(w: Int, h: Int, lines: Int = 6, buttons: Int = 4, font: Float = 1f) = WidgetLayout.plan(w.toFloat(), h.toFloat(), lines, buttons, font)

  @Test fun oneCellIsTheMainButtonAlone() = assertEquals(WidgetPlan(WidgetShape.COLUMN, 0, 1, false), plan(74, 84))

  @Test fun aTallNarrowOneStacksButtons() {
    assertEquals(WidgetPlan(WidgetShape.COLUMN, 0, 3, false), plan(74, 184))
    assertEquals(4, plan(74, 800).buttons)
  }

  @Test fun aLowOneIsARowThatGainsTextThenButtons() {
    assertEquals(WidgetPlan(WidgetShape.BUTTONS, 0, 2, false), plan(150, 84))
    assertEquals(WidgetPlan(WidgetShape.ROW, 1, 1, false), plan(222, 84))
    assertEquals(WidgetPlan(WidgetShape.ROW, 1, 4, false), plan(390, 84))
  }

  @Test fun aCardGainsLinesWithHeightAndButtonsAndLabelsWithWidth() {
    assertEquals(WidgetPlan(WidgetShape.CARD, 1, 2, false), plan(150, 130))
    assertEquals(WidgetPlan(WidgetShape.CARD, 2, 4, true), plan(360, 180))
    assertEquals(WidgetPlan(WidgetShape.CARD, 6, 4, true), plan(360, 400))
    assertEquals(5, plan(360, 180, buttons = 5).buttons)
  }

  // Measured on the owner's phone, 2026-12-25: four by two cells is about 332 by 164 dp.
  @Test fun theSizeItIsFirstPlacedAtNamesItsButtons() = assertEquals(WidgetPlan(WidgetShape.CARD, 2, 4, true), plan(332, 162))

  @Test fun biggerTextMeansFewerLinesNotCutOnes() {
    assertTrue(plan(360, 260, font = 1.5f).lines < plan(360, 260).lines)
    assertEquals(plan(360, 260), plan(360, 260, font = 0.85f))
  }

  // Everything drawn fits inside the widget, and growing it never takes something away, at every size a launcher can report.
  @Test fun everythingDrawnFitsAtEverySize() {
    for (font in listOf(1f, 1.3f, 2f)) for (n in 1..5) for (w in 40..900 step 7) for (h in 40..900 step 7) {
      val p = plan(w, h, buttons = n, font = font)
      val at = "$w x $h, $n buttons, font $font: $p"
      assertTrue(at, p.buttons in 1..n && p.lines in 0..6)
      val across = p.buttons * WidgetLayout.BUTTON + (p.buttons - 1) * WidgetLayout.GAP
      when (p.shape) {
        WidgetShape.COLUMN -> assertTrue(at, p.buttons == 1 || across + 2 * WidgetLayout.EDGE <= h)
        WidgetShape.BUTTONS -> assertTrue(at, across + 2 * WidgetLayout.EDGE <= w)
        WidgetShape.ROW -> assertTrue(at, across + 2 * WidgetLayout.EDGE + WidgetLayout.ROW_TEXT + WidgetLayout.GAP <= w)
        WidgetShape.CARD -> {
          assertTrue(at, across + 2 * WidgetLayout.PAD <= w)
          val used = 2 * WidgetLayout.PAD + (WidgetLayout.TITLE + p.lines * WidgetLayout.LINE) * font + WidgetLayout.GAP + if (p.labels) WidgetLayout.NAMED + WidgetLayout.LABEL * font else WidgetLayout.BUTTON
          assertTrue(at, p.lines >= 1 && used <= h + 0.01f)
        }
      }
    }
  }

  @Test fun noLinesOrButtonsDrawsNone() {
    assertEquals(WidgetPlan(WidgetShape.CARD, 0, 0, false), plan(360, 180, lines = 0, buttons = 0).copy(labels = false))
    assertEquals(0, plan(360, 84, lines = 0).lines)
  }
}
