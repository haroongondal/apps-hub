package expo.modules.haloengine.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class OverlayPowerTest {
  /** A stand-in for EdgeView: like it, it loops only while visible and laid out, and is laid out only while visible. */
  private class FakeEdge : OverlayPower.Edge {
    override var visible = true
    override var laidOut = false
    override var moving = false
    override fun kick() { if (visible && laidOut) moving = true }
    override fun stop() { moving = false }
  }

  private var music = false
  private val edge = FakeEdge()
  private val power = OverlayPower(edge) { music }

  private fun laidOut() {
    edge.laidOut = true
    power.sync()
  }

  @Test fun withNothingPlayingTheSurfaceIsGivenBackAfterTheFirstLayout() {
    power.sync()
    assertTrue("the edge path gets its size from the first layout", edge.visible)
    laidOut()
    assertFalse(edge.visible)
  }

  @Test fun musicShowsItAndTheEndOfTheSongFreesIt() {
    laidOut()
    music = true
    power.kick()
    assertTrue(edge.visible && edge.moving)
    music = false
    edge.moving = false // the fade is over and the loop ended
    power.sync()
    assertFalse(edge.visible)
  }

  @Test fun aFadeIsNotCutShort() {
    laidOut()
    music = true
    power.kick()
    music = false
    power.sync()
    assertTrue("still fading out", edge.visible && edge.moving)
  }

  @Test fun aDarkScreenFreesItMidSongAndTheSongShowsAgainAfterwards() {
    laidOut()
    music = true
    power.kick()
    power.resting = true
    assertFalse("screen off", edge.visible || edge.moving)
    power.kick()
    assertFalse("sound on a dark screen changes nothing", edge.visible || edge.moving)
    power.resting = false
    assertTrue(edge.visible && edge.moving)
  }

  @Test fun aHideRuleDoesTheSame() {
    laidOut()
    music = true
    power.kick()
    power.hidden = true
    assertFalse(edge.visible || edge.moving)
    power.resting = true
    power.resting = false
    assertFalse("still hidden by the rule", edge.visible)
    power.hidden = false
    assertTrue(edge.visible && edge.moving)
  }

  @Test fun startedOnADarkScreenItIsLaidOutWhenTheScreenComesOn() {
    edge.visible = false
    power.resting = true
    assertFalse(edge.visible)
    music = true
    power.resting = false
    assertTrue(edge.visible)
    assertEquals("no size yet, so nothing moves", false, edge.moving)
    laidOut()
    assertTrue("the kick lost before the layout is made up for", edge.moving)
  }
}
