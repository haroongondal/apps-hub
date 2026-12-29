package expo.modules.haloengine.core

import expo.modules.haloengine.core.faces.BookPage
import expo.modules.haloengine.core.faces.Handwritten
import expo.modules.haloengine.core.faces.MonthPage
import expo.modules.haloengine.core.faces.Moon
import expo.modules.haloengine.core.faces.RadioDial
import expo.modules.haloengine.core.faces.TallLines
import expo.modules.haloengine.core.faces.moonPhase
import java.time.LocalDate
import java.util.Locale
import kotlin.math.abs
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** What each of the six newer faces promises; FacesTest and ReadyThemesTest hold what every face must keep. */
class NewFacesTest {
  private val white = 0xFFFFFFFF.toInt()
  private val pink = 0xFFF472B6.toInt()

  private fun draw(face: Face, day: LocalDate, hour: Int = 10, minute: Int = 9, options: FaceOptions = FaceOptions()) = DrawList().also {
    face.draw(FaceInput(hour, minute, 0, "Wed 18 Nov", 87, false, null, intArrayOf(white, pink), 66f, 66f, 1014f, 2334f, options, day.toEpochDay()), it)
  }

  private fun DrawList.texts() = (0 until opCount).filter { kind[it] == DrawList.TEXT }.map { text[it]!! }
  private val nov18 = LocalDate.of(2026, 11, 18)

  // Eclipses, whose times are known to the minute: the moon is exactly new at a solar one and exactly full at a lunar one.
  @Test fun theMoonIsNewAtSolarEclipsesAndFullAtLunarOnes() {
    fun off(d: LocalDate, hour: Int, minute: Int, want: Float) = abs(moonPhase(d.toEpochDay(), hour, minute) - want).let { minOf(it, 1f - it) }
    for ((d, h, m) in listOf(Triple(LocalDate.of(2024, 4, 8), 18, 21), Triple(LocalDate.of(2026, 8, 12), 17, 46))) assertTrue("$d", off(d, h, m, 0f) < 0.025f)
    for ((d, h, m) in listOf(Triple(LocalDate.of(2025, 9, 7), 18, 12), Triple(LocalDate.of(2026, 3, 3), 11, 34))) assertTrue("$d", off(d, h, m, 0.5f) < 0.025f)
  }

  @Test fun theMoonGrowsFromTheRightAndShrinksToTheLeft() {
    // Middle of the lit lines against the middle of the disc, a few days after new and a few days before the next.
    fun lit(d: LocalDate) = draw(Moon(), d).let { o -> (0 until o.opCount).filter { o.kind[it] == DrawList.POLYLINE && o.count[it] == 2 }.map { (o.points[o.start[it]] + o.points[o.start[it] + 2]) / 2f } }
    assertTrue(lit(LocalDate.of(2026, 8, 16)).average() > 540 + 100)
    assertTrue(lit(LocalDate.of(2026, 8, 8)).average() < 540 - 100)
    assertEquals("a full moon is even", 540.0, lit(LocalDate.of(2026, 3, 3)).average(), 25.0)
    val new = draw(Moon(), LocalDate.of(2026, 8, 12), 17, 46)
    val rim = (0 until new.opCount).filter { new.kind[it] == DrawList.POLYLINE && new.closed[it] }
    assertEquals("a new moon still has its rim", 1, rim.size)
    val xs = (0 until new.count[rim[0]]).map { new.points[new.start[rim[0]] + 2 * it] }
    assertEquals(540f, (xs.min() + xs.max()) / 2f, 1f)
    assertTrue("a whole moon wide: ${xs.max() - xs.min()}", xs.max() - xs.min() > 0.4f * 948f)
    assertTrue("and nothing of it is lit", (0 until new.opCount).none { new.kind[it] == DrawList.POLYLINE && !new.closed[it] && new.size[it] > 3f && abs(new.points[new.start[it] + 2] - new.points[new.start[it]]) > 20f })
  }

  @Test fun theBookPageSaysTheTimeTwiceAndNumbersThePageByTheDay() {
    val t = draw(BookPage { Locale.UK }, nov18, 14, 16).texts()
    assertEquals(listOf("Wednesday", "18 Nov", "14:16", "It is quarter past two.", "322  ·  87%"), t)
    assertEquals(listOf("14:16", "It is quarter past two.", "322"), draw(BookPage { Locale.UK }, nov18, 14, 16, FaceOptions(date = false, battery = false)).texts())
  }

  @Test fun theMonthHasEveryDayUnderItsWeekdayAndRingsToday() {
    for ((day, column) in listOf(nov18 to 2, LocalDate.of(2027, 2, 1) to 0, LocalDate.of(2028, 2, 29) to 1, LocalDate.of(2026, 8, 30) to 6)) {
      val o = draw(MonthPage { Locale.UK }, day)
      val days = o.texts().filter { it.toIntOrNull() != null }
      assertEquals((1..day.lengthOfMonth()).map { "$it" }, days)
      val ring = (0 until o.opCount).single { o.closed[it] }
      val today = (0 until o.opCount).single { o.kind[it] == DrawList.TEXT && o.text[it] == "${day.dayOfMonth}" && o.color[it] == pink }
      val heads = (0 until o.opCount).filter { o.kind[it] == DrawList.TEXT && o.text[it] in setOf("M", "T", "W", "F", "S") }
      assertEquals("$day", o.points[o.start[heads[column]]], o.points[o.start[today]], 0.01f)
      val xs = (0 until o.count[ring]).map { o.points[o.start[ring] + 2 * it] }
      assertEquals(o.points[o.start[today]], (xs.max() + xs.min()) / 2f, 1f)
    }
  }

  @Test fun theMonthAndTheWeekdayFollowThePhonesLanguage() {
    assertTrue("Novembre" in draw(MonthPage { Locale.FRANCE }, nov18).texts())
    assertTrue("Mittwoch" in draw(BookPage { Locale.GERMANY }, nov18).texts())
  }

  @Test fun theNoteReadsLikeTheWordClock() {
    val plain = FaceOptions(date = false, battery = false)
    assertEquals(listOf("twenty-five to", "one"), draw(Handwritten(), nov18, 12, 37, plain).texts())
    assertEquals(listOf("nine", "o’clock"), draw(Handwritten(), nov18, 9, 0, plain).texts())
  }

  @Test fun theRadioIsTunedToNow() {
    for ((h, m) in listOf(10 to 9, 0 to 2, 23 to 58, 12 to 30)) {
      val o = draw(RadioDial(), nov18, h, m)
      val near = (0 until o.opCount).filter { o.kind[it] == DrawList.TEXT && o.text[it]!!.length == 2 }.minBy { abs(o.points[o.start[it]] - 540f) }
      assertEquals("$h:$m", two(if (m <= 30) h else (h + 1) % 24), o.text[near])
      // The scale moves and the needle stays.
      assertTrue((0 until o.opCount).any { o.kind[it] == DrawList.POLYLINE && o.color[it] == pink && o.points[o.start[it]] == 540f })
    }
  }

  @Test fun theTallDigitsAreTenDifferentShapesAndFillTheWidth() {
    fun minuteDigit(d: Int) = draw(TallLines(), nov18, 10, d, FaceOptions(date = false, battery = false)).let { o -> (0 until o.opCount).filter { o.color[it] == pink } to o }
    val shapes = (0..9).map { d -> minuteDigit(d).let { (ops, o) -> ops.flatMap { i -> List(2 * o.count[i]) { k -> o.points[o.start[i] + k] } } } }
    assertEquals(10, shapes.toSet().size)
    val (_, o) = minuteDigit(8)
    val xs = (0 until o.opCount).flatMap { i -> List(o.count[i]) { k -> o.points[o.start[i] + 2 * k] } }
    assertTrue("${xs.min()}..${xs.max()}", xs.max() - xs.min() > 0.85f * 948f)
    val lone = draw(TallLines(), nov18, 9, 0, FaceOptions(h24 = false))
    val hour = (0 until lone.opCount).filter { lone.kind[it] == DrawList.POLYLINE && lone.color[it] == white }.flatMap { i -> List(lone.count[i]) { k -> lone.points[lone.start[i] + 2 * k] } }
    assertEquals("a lone hour stands in the middle", 540f, (hour.min() + hour.max()) / 2f, 1f)
  }
}
