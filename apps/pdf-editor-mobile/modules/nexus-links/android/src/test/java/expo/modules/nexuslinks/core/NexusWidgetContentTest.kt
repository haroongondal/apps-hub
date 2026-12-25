package expo.modules.nexuslinks.core

import java.time.LocalDateTime
import java.time.ZoneId
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class NexusWidgetContentTest {
  private val zone = ZoneId.of("Asia/Karachi")
  private fun at(s: String) = LocalDateTime.parse(s).atZone(zone).toInstant().toEpochMilli()
  private val now = at("2026-12-25T14:00")
  private fun item(title: String, due: String) = """{"title":"$title","dueAt":${at(due)}}"""
  private fun file(vararg items: String) = """{"v":1,"on":true,"items":[${items.joinToString(",")}]}"""

  @Test fun itListsWhatIsDueInTheNextSevenDays() {
    val c = NexusWidgetContent.build(
      file(item("Gone", "2026-12-24T23:59"), item("Renew passport", "2026-12-25T23:59"), item("Car papers", "2026-12-26T23:59"), item("Warranty", "2026-12-31T23:59"), item("Later", "2027-01-01T00:00")), now, zone,
    )
    assertEquals(listOf("Renew passport" to "Today", "Car papers" to "Tomorrow", "Warranty" to "Thu"), c.lines.map { it.text to it.detail })
    assertEquals(listOf("Note", "Voice", "Meeting", "Scan", "Ask"), c.buttons.map { it.label })
  }

  @Test fun noFileOrAGarbledOneStillHasItsButtons() {
    for (text in listOf(null, "", "{", """{"v":2,"on":true,"items":[]}""", file())) {
      val c = NexusWidgetContent.build(text, now, zone)
      assertTrue("$text", c.lines.isEmpty() && c.buttons.size == 5)
      assertEquals(if (text == null) "Open Nexus to see what is due" else "Nothing due this week", c.empty)
    }
  }

  @Test fun anItemWrittenWeeksAgoAppearsOnceItsWeekComes() {
    val written = file(item("Car papers", "2027-01-20T23:59"))
    assertTrue(NexusWidgetContent.build(written, now, zone).lines.isEmpty())
    assertEquals(listOf("Car papers" to "Tomorrow"), NexusWidgetContent.build(written, at("2027-01-19T09:00"), zone).lines.map { it.text to it.detail })
  }

  @Test fun theShareItselfStillServesTodayAlone() {
    assertEquals(listOf("Renew passport"), ProvidedRows.today(file(item("Renew passport", "2026-12-25T23:59"), item("Car papers", "2026-12-26T23:59")), now, zone).map { it.title })
  }
}
