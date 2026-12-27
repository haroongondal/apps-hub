package expo.modules.inflowcore.core

import java.time.LocalDateTime
import java.time.LocalTime
import java.time.DayOfWeek
import java.time.LocalDate
import java.time.ZoneId
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class BootRearmTest {
  @Test fun bootAndANewTimeOrZoneReArmTheSummaryTheMedicinesTheBillsTheToDosAndTheKeepAliveOnceEachInThatOrder() {
    for (action in listOf("android.intent.action.BOOT_COMPLETED", "android.intent.action.TIME_SET", "android.intent.action.TIMEZONE_CHANGED")) {
      val calls = mutableListOf<String>()
      assertTrue(BootRearm.onBoot(action, { calls += "summary" }, { calls += "medicines" }, { calls += "bills" }, { calls += "todos" }, { calls += "keepAlive" }))
      assertEquals(listOf("summary", "medicines", "bills", "todos", "keepAlive"), calls)
    }
  }

  @Test fun anyOtherActionReArmsNothing() {
    var calls = 0
    for (a in listOf(null, "", "android.intent.action.LOCKED_BOOT_COMPLETED", "android.intent.action.MY_PACKAGE_REPLACED", "boot_completed")) {
      assertFalse(a.toString(), BootRearm.onBoot(a, { calls++ }, { calls++ }, { calls++ }, { calls++ }, { calls++ }))
    }
    assertEquals(0, calls)
  }

  @Test fun aSummaryThatFailsStillReArmsTheMedicines() {
    var medicines = 0
    try {
      BootRearm.onBoot(BootRearm.BOOT_COMPLETED, { throw IllegalStateException("store locked") }, { medicines++ }, {}, {}, {})
    } catch (_: IllegalStateException) {
    }
    assertEquals(1, medicines)
  }

  @Test fun anyArmThatFailsStillLetsTheOthersRunAndTheFirstFailureIsThrownAfterThem() {
    val calls = mutableListOf<String>()
    var thrown: Throwable? = null
    try {
      BootRearm.onBoot(BootRearm.BOOT_COMPLETED, { calls += "summary" }, { throw IllegalStateException("first") }, { throw IllegalArgumentException("second") }, { calls += "todos" }, { calls += "keepAlive" })
    } catch (e: Throwable) {
      thrown = e
    }
    assertEquals(listOf("summary", "todos", "keepAlive"), calls)
    assertEquals("first", thrown?.message)
  }

  // The boot receiver and the listener's reconnect both run the sweep after a restart: the second run notifies nothing again.
  @Test fun theMedicineSweepRunTwiceAfterARestartNotifiesEachDoseOnce() {
    val karachi = ZoneId.of("Asia/Karachi")
    fun at(s: String) = LocalDateTime.parse(s).atZone(karachi).toInstant().toEpochMilli()
    val s = MemoryMedicineStore().apply {
      meds[1L] = Medicine(1L, "Vitamin D", "1 tablet", listOf(LocalTime.parse("08:00")), DayOfWeek.values().toSet(), LocalDate.parse("2026-03-01"), null, true, 0L)
    }
    Medicines.tick(s, at("2026-03-10T07:00"), karachi)
    val boot = Medicines.tick(s, at("2026-03-10T08:05"), karachi)
    val listener = Medicines.tick(s, at("2026-03-10T08:05") + 1, karachi)
    assertEquals(1, boot.notify.size)
    assertTrue(listener.notify.isEmpty() && listener.missed.isEmpty())
    assertEquals(boot.nextAlarm, listener.nextAlarm)
  }
}
