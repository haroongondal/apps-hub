package expo.modules.aihubcore.core

import androidx.biometric.BiometricPrompt
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class CardTurnTest {
  @Test fun onlyTheNewestCardHoldsTheTurn() {
    val turn = CardTurn()
    assertFalse("before any card", turn.holds(0))
    val first = turn.next()
    assertTrue(turn.holds(first))
    val second = turn.next()
    assertFalse("replaced", turn.holds(first))
    assertTrue(turn.holds(second))
    assertFalse("a card that never got a number", turn.holds(-1))
  }

  @Test fun aFingerprintOpensOneCardUntilItIsLeft() {
    val turn = CardTurn()
    val card = turn.next()
    fun yes(c: Int) = turn.unlock(c, OwnerAnswer.YES, inSight = true, phoneLocked = false)
    assertFalse(turn.unlocked(card))
    assertTrue(yes(card))
    assertTrue(turn.unlocked(card))
    turn.lock()
    assertFalse("out of sight", turn.unlocked(card))
    yes(card)
    val next = turn.next()
    assertFalse("the next card asks again", turn.unlocked(next))
    assertFalse(turn.unlocked(card))
    assertFalse(yes(card))
    assertFalse("an old card's fingerprint opens nothing", turn.unlocked(card) || turn.unlocked(next))
    assertTrue(yes(next))
    yes(card)
    assertTrue("and shuts nothing", turn.unlocked(next))
  }

  // Every rule alone keeps the card shut.
  @Test fun onlyTheOwnersYesOpensACardThatIsInSightOnAnUnlockedPhone() {
    fun opens(answer: OwnerAnswer, inSight: Boolean = true, phoneLocked: Boolean = false, replaced: Boolean = false): Boolean {
      val turn = CardTurn()
      val card = turn.next()
      if (replaced) turn.next()
      return turn.unlock(card, answer, inSight, phoneLocked).also { assertEquals(it, turn.unlocked(card)) }
    }
    assertTrue("yes", opens(OwnerAnswer.YES))
    assertFalse("no, or never asked", opens(OwnerAnswer.NOT_ASKED))
    assertFalse("an error", opens(OwnerAnswer.error(BiometricPrompt.ERROR_LOCKOUT)))
    assertFalse("cancelled", opens(OwnerAnswer.error(BiometricPrompt.ERROR_USER_CANCELED)))
    assertFalse("a replaced card", opens(OwnerAnswer.YES, replaced = true))
    assertFalse("a stopped screen", opens(OwnerAnswer.YES, inSight = false))
    assertFalse("a locked phone", opens(OwnerAnswer.YES, phoneLocked = true))
  }

  @Test fun withoutAFingerprintOnlyInflowOpensNeverTheBrokerAccount() {
    val turn = CardTurn()
    val card = turn.next()
    assertFalse(turn.inflowOpen(card))
    assertTrue(turn.openInflow(card, without = true, inSight = true, phoneLocked = false))
    assertTrue(turn.inflowOpen(card))
    assertFalse("unlocked is the owner's fingerprint alone", turn.unlocked(card))
    turn.lock()
    assertFalse("out of sight", turn.inflowOpen(card))
    turn.unlock(card, OwnerAnswer.YES, inSight = true, phoneLocked = false)
    assertTrue("the fingerprint opens both", turn.inflowOpen(card) && turn.unlocked(card))
  }

  // Every rule alone keeps Inflow shut, and shuts it again when it was open.
  @Test fun inflowOpensOnlyForTheNewestCardInSightOnAnUnlockedPhone() {
    fun opens(without: Boolean = true, inSight: Boolean = true, phoneLocked: Boolean = false): Boolean {
      val turn = CardTurn()
      val card = turn.next()
      turn.openInflow(card, without = true, inSight = true, phoneLocked = false)
      return turn.openInflow(card, without, inSight, phoneLocked).also { assertEquals(it, turn.inflowOpen(card)) }
    }
    assertTrue(opens())
    assertFalse("the choice was turned back, or was never clear", opens(without = false))
    assertFalse("a stopped screen", opens(inSight = false))
    assertFalse("a locked phone", opens(phoneLocked = true))

    val turn = CardTurn()
    val old = turn.next()
    turn.openInflow(old, without = true, inSight = true, phoneLocked = false)
    val card = turn.next()
    assertFalse("the next card asks again", turn.inflowOpen(card) || turn.inflowOpen(old))
    assertFalse("a replaced card", turn.openInflow(old, without = true, inSight = true, phoneLocked = false))
    assertFalse(turn.inflowOpen(old) || turn.inflowOpen(card))
    turn.openInflow(card, without = true, inSight = true, phoneLocked = false)
    turn.openInflow(old, without = false, inSight = true, phoneLocked = false)
    assertTrue("an old card shuts nothing", turn.inflowOpen(card))
    assertFalse("before any card", CardTurn().openInflow(0, without = true, inSight = true, phoneLocked = false))
  }

  @Test fun noErrorOfThePromptEverCountsAsTheOwner() {
    for (code in -5..100) assertFalse("$code", OwnerAnswer.error(code).yes)
    for (code in listOf(BiometricPrompt.ERROR_USER_CANCELED, BiometricPrompt.ERROR_NEGATIVE_BUTTON, BiometricPrompt.ERROR_CANCELED)) assertNull("closed by the owner", OwnerAnswer.error(code).message)
    for (code in listOf(BiometricPrompt.ERROR_NO_BIOMETRICS, BiometricPrompt.ERROR_NO_DEVICE_CREDENTIAL)) assertTrue(OwnerAnswer.error(code).message!!.startsWith("Set up a fingerprint"))
    assertTrue(OwnerAnswer.error(BiometricPrompt.ERROR_TIMEOUT).message!!.endsWith("Try again."))
    assertTrue(OwnerAnswer.YES.yes)
    assertFalse(OwnerAnswer.NOT_ASKED.yes)
  }

  @Test fun theButtonsAppBelongsToTheCardItOpenedAndToNoOther() {
    val turn = CardTurn()
    val tile = turn.next()
    assertNull("the tile, the shortcut, AI hub's row", turn.from(tile))
    turn.askedBy("inflow")
    val card = turn.next()
    assertEquals("inflow", turn.from(card))
    val next = turn.next()
    assertNull("opened again from the tile", turn.from(next))
    assertNull("an old card", turn.from(card))
  }

  // An old window's "cancelled" must not settle what the new card has open.
  @Test fun aWindowsCodeBelongsToOneCard() {
    val turn = CardTurn()
    val seen = mutableSetOf<Int>()
    repeat(4096) {
      turn.next()
      assertTrue(seen.add(turn.speechCode))
      assertTrue(seen.add(turn.handOverCode))
    }
    assertTrue("FragmentActivity takes 16 bits", seen.all { it in 1..0xffff })
    val old = turn.speechCode
    turn.next()
    assertNotEquals(old, turn.speechCode)
    assertEquals(turn.speechCode, turn.speechCode)
  }
}
