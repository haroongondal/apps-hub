package androidx.health.connect.client.aggregate

public class AggregateMetric<out T : Any> internal constructor()

public class AggregationResult internal constructor() {
  public operator fun contains(metric: AggregateMetric<*>): Boolean = TODO("stand-in")
  public operator fun <T : Any> get(metric: AggregateMetric<T>): T? = TODO("stand-in")
}
