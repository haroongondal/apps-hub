// Stand-ins for the records Inflow reads: Record, StepsRecord, HeartRateRecord and SleepSessionRecord.
package androidx.health.connect.client.records

import androidx.health.connect.client.aggregate.AggregateMetric
import androidx.health.connect.client.records.metadata.Metadata
import java.time.Instant
import java.time.ZoneOffset

public interface Record {
  public val metadata: Metadata
}

public class StepsRecord(
  public val startTime: Instant,
  public val startZoneOffset: ZoneOffset?,
  public val endTime: Instant,
  public val endZoneOffset: ZoneOffset?,
  public val count: Long,
  override val metadata: Metadata,
) : Record {
  public companion object {
    @JvmField public val COUNT_TOTAL: AggregateMetric<Long> = TODO("stand-in")
  }
}

public class HeartRateRecord(
  public val startTime: Instant,
  public val startZoneOffset: ZoneOffset?,
  public val endTime: Instant,
  public val endZoneOffset: ZoneOffset?,
  public val samples: List<Sample>,
  override val metadata: Metadata,
) : Record {
  public companion object {
    @JvmField public val BPM_AVG: AggregateMetric<Long> = TODO("stand-in")
    @JvmField public val BPM_MIN: AggregateMetric<Long> = TODO("stand-in")
    @JvmField public val BPM_MAX: AggregateMetric<Long> = TODO("stand-in")
    @JvmField public val MEASUREMENTS_COUNT: AggregateMetric<Long> = TODO("stand-in")
  }
  public class Sample(public val time: Instant, public val beatsPerMinute: Long)
}

public class SleepSessionRecord(
  public val startTime: Instant,
  public val startZoneOffset: ZoneOffset?,
  public val endTime: Instant,
  public val endZoneOffset: ZoneOffset?,
  override val metadata: Metadata,
  public val title: String? = null,
  public val notes: String? = null,
  public val stages: List<Stage> = emptyList(),
) : Record {
  public companion object {
    public const val STAGE_TYPE_UNKNOWN: Int = 0
    public const val STAGE_TYPE_AWAKE: Int = 1
    public const val STAGE_TYPE_SLEEPING: Int = 2
    public const val STAGE_TYPE_OUT_OF_BED: Int = 3
    public const val STAGE_TYPE_LIGHT: Int = 4
    public const val STAGE_TYPE_DEEP: Int = 5
    public const val STAGE_TYPE_REM: Int = 6
    public const val STAGE_TYPE_AWAKE_IN_BED: Int = 7
  }
  public class Stage(public val startTime: Instant, public val endTime: Instant, public val stage: Int)
}
