package expo.modules.aihubcore.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Test

class JarvisLinksTest {
  private val todo = "com.haroon.inflow.action.ADD_TODO"
  private val task = "com.haroon.deputy.action.PROPOSE_TASK"
  private val question = "com.haroon.pdfeditor.action.ASK_NEXUS"

  @Test fun onlyInflowDeputyAndNexusCanBeStarted() {
    assertEquals(mapOf(todo to "com.haroon.inflow", task to "com.haroon.deputy", question to "com.haroon.pdfeditor"), JarvisLinks.TARGETS.mapValues { it.value.pkg })
    for (a in listOf("com.haroon.strongroom.action.OPEN", "com.haroon.inflow.action.ADD_MEDICINE", "android.intent.action.CALL", "")) assertNull(a, JarvisLinks.plan(a, mapOf("title" to "x")))
  }

  @Test fun onlyInflowDeputyAndNexusHaveAButton() {
    assertEquals(mapOf("com.haroon.inflow" to "inflow", "com.haroon.deputy" to "deputy", "com.haroon.pdfeditor" to "nexus"), JarvisLinks.BUTTONS)
    for (pkg in listOf("com.haroon.strongroom", "com.haroon.designeditor", "com.haroon.aihub", null)) assertNull("$pkg", JarvisLinks.BUTTONS[pkg])
  }

  // The bridge sends every number as a Double; Inflow takes a Long.
  @Test fun aTodoKeepsItsTitleAndTime() {
    assertEquals(JarvisLinks.Start("com.haroon.inflow", mapOf("title" to "Call the plumber", "dueAt" to 1_800_000_000_000L)), JarvisLinks.plan(todo, mapOf("title" to "Call the plumber", "dueAt" to 1.8e12)))
    assertEquals(mapOf("title" to "Call the plumber"), JarvisLinks.plan(todo, mapOf("title" to "Call the plumber"))!!.extras)
  }

  @Test fun extrasTheOtherAppWouldRefuseAreNotSent() {
    for (raw in listOf(emptyMap(), mapOf("title" to "x".repeat(201)), mapOf("title" to 5), mapOf("title" to "x", "extra" to "y"), mapOf("title" to "x", "dueAt" to 1.5))) assertNull("$raw", JarvisLinks.plan(todo, raw))
    assertNull(JarvisLinks.plan(task, mapOf("task" to "x".repeat(301))))
    assertNull(JarvisLinks.plan(question, mapOf("question" to "x".repeat(301))))
    assertNull("nothing but the sentence", JarvisLinks.plan(question, mapOf("question" to "x", "send" to true)))
    assertEquals(mapOf("question" to "What does my lease say?"), JarvisLinks.plan(question, mapOf("question" to "What does my lease say?"))!!.extras)
  }

  @Test fun onlyAnOkResultCountsAsDone() {
    assertEquals("added", JarvisLinks.outcome(true, "added"))
    assertEquals("handed_over", JarvisLinks.outcome(true, "handed_over"))
    for (code in listOf(null, "cancelled")) for (ok in listOf(true, false)) assertEquals("cancelled", JarvisLinks.outcome(ok, code))
    assertEquals("refused", JarvisLinks.outcome(false, "added"))
    assertEquals("refused", JarvisLinks.outcome(false, "bad_extras"))
    assertEquals("refused", JarvisLinks.outcome(true, "something new"))
  }

  private fun json(extra: String, job: String = "chat") =
    """{"apiVersion":3,"requestId":"r1","job":"$job","priority":"foreground","messages":[{"role":"user","content":"hi"}]$extra}"""

  @Test fun jarvisAsksGroqAndNothingElse() {
    val r = JarvisRequest.check(json(""","service":"groq""""))
    assertFalse("no hand-over to Gemini", routeFor(r, Settings.models(null)).fallback)
    assertEquals(Service.GROQ, routeFor(r, Settings.models("""{"chat":{"service":"gemini","model":"m"}}""")).choice.service)
    for (bad in listOf(json(""), json(""","service":"gemini""""), json(""","mime":"image/png"""", job = "vision"))) assertThrows(IllegalArgumentException::class.java) { JarvisRequest.check(bad) }
    assertThrows(BadRequest::class.java) { JarvisRequest.check("nonsense") }
  }
}
