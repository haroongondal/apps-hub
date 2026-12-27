package expo.modules.deputyagent.core

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class AnswerCardTest {
  @Test fun anAnswerOrAReasonIsShownAndAnEndTheOwnerChoseIsNot() {
    assertEquals("Deputy finished" to "07:30", AnswerCard.of(RunResult(RunStatus.DONE, " 07:30 ")))
    assertEquals("Deputy couldn't finish" to "No network", AnswerCard.of(RunResult(RunStatus.FAILED, "No network")))
    assertEquals("Deputy hit a limit" to "Stopped at the 30-step limit.", AnswerCard.of(RunResult(RunStatus.CAPPED, "Stopped at the 30-step limit.")))
    for (s in listOf(RunStatus.STOPPED, RunStatus.DECLINED, RunStatus.INTERRUPTED)) assertNull(AnswerCard.of(RunResult(s, "x")))
    for (none in listOf(null, "", "  ")) assertNull(AnswerCard.of(RunResult(RunStatus.DONE, none)))
  }

  // The glue needs a device, so its source text is pinned (as in LockScreenNoticeTest).
  @Test fun theAnswerCardIsHiddenOnALockedPhoneLikeTheApprovalAndShownAfterTheRunsOwnCardsAreGone() {
    val chip = File("src/main/java/expo/modules/deputyagent/android/StopChip.kt").readText()
    val answer = chip.substringAfter("fun answer(").substringBefore("\n  }\n")
    assertTrue(answer, answer.contains("attach(s, frame"))
    assertTrue(chip.substringAfter("fun gate(").substringBefore("\n  }\n").contains("attach(s, frame"))
    val attach = chip.substringAfter("private fun attach(").substringBefore("\n  }\n")
    assertTrue(attach, attach.contains("lockCard(locked(s))") && attach.contains("ACTION_SCREEN_OFF"))
    val end = File("src/main/java/expo/modules/deputyagent/android/AgentRuntime.kt").readText().substringAfter("} finally {").substringBefore("DeputyWidget.refresh(app)")
    assertTrue(end, end.indexOf("StopChip.hide()") in 0 until end.indexOf("showAnswer(result)"))
  }

  @Test fun theAnswerCardIsKeptOutOfPicturesClosesByItselfAndNoticesALockWithoutABroadcast() {
    val chip = File("src/main/java/expo/modules/deputyagent/android/StopChip.kt").readText()
    val answer = chip.substringAfter("fun answer(").substringBefore("\n  }\n")
    assertTrue(answer, answer.contains("secure = true") && answer.contains("main.postDelayed(closeAnswer, AnswerCard.SHOWN_MS)"))
    assertTrue(chip.substringAfter("private fun attach(").substringBefore("\n  }\n").let { it.contains("if (secure) WindowManager.LayoutParams.FLAG_SECURE") && it.contains("postDelayed(watchLock") })
    // Lockdown locks the phone with the screen on and tells no app.
    assertTrue(chip.substringAfter("private val watchLock").substringBefore("\n  }\n").contains("lockCard("))
    val gone = chip.substringAfter("private fun removeCard()")
    assertTrue(gone.contains("removeCallbacks(watchLock)") && gone.contains("removeCallbacks(closeAnswer)"))
  }

  // The notification and History keep it; hours later, a card over whatever is open would be out of place.
  @Test fun anAnswerTheLockHidIsDroppedAndNotShownAfterUnlocking() {
    val chip = File("src/main/java/expo/modules/deputyagent/android/StopChip.kt").readText()
    val answer = chip.substringAfter("fun answer(").substringBefore("\n  }\n")
    assertTrue(answer, answer.indexOf("if (locked(s)) return@post") in 1 until answer.indexOf("attach("))
    val lock = chip.substringAfter("private fun lockCard(").substringBefore("\n  }\n")
    assertTrue(lock, lock.contains("if (locked && cardIsAnswer) return removeCard()"))
  }
}
