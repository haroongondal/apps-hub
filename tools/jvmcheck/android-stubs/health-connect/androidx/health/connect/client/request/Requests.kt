package androidx.health.connect.client.request

import androidx.health.connect.client.aggregate.AggregateMetric
import androidx.health.connect.client.records.Record
import androidx.health.connect.client.time.TimeRangeFilter
import kotlin.reflect.KClass

public class DataOrigin(public val packageName: String)

public class AggregateRequest(
  internal val metrics: Set<AggregateMetric<*>>,
  internal val timeRangeFilter: TimeRangeFilter,
  internal val dataOriginFilter: Set<DataOrigin> = emptySet(),
)

public class ReadRecordsRequest<T : Record>(
  public val recordType: KClass<T>,
  public val timeRangeFilter: TimeRangeFilter,
  public val dataOriginFilter: Set<DataOrigin> = emptySet(),
  public val ascendingOrder: Boolean = true,
  public val pageSize: Int = 1000,
  public val pageToken: String? = null,
)
