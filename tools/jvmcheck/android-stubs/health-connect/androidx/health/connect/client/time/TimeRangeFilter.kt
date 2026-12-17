package androidx.health.connect.client.time

import java.time.Instant
import java.time.LocalDateTime

public class TimeRangeFilter internal constructor() {
  public companion object {
    @JvmStatic public fun between(startTime: Instant, endTime: Instant): TimeRangeFilter = TODO("stand-in")
    @JvmStatic public fun between(startTime: LocalDateTime, endTime: LocalDateTime): TimeRangeFilter = TODO("stand-in")
    @JvmStatic public fun before(endTime: Instant): TimeRangeFilter = TODO("stand-in")
    @JvmStatic public fun after(startTime: Instant): TimeRangeFilter = TODO("stand-in")
  }
}
