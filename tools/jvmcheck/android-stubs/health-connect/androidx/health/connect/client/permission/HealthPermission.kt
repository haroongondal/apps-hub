package androidx.health.connect.client.permission

import androidx.health.connect.client.records.Record
import kotlin.reflect.KClass

public class HealthPermission internal constructor() {
  public companion object {
    @JvmStatic public fun getReadPermission(recordType: KClass<out Record>): String = TODO("stand-in")
    @JvmStatic public fun getWritePermission(recordType: KClass<out Record>): String = TODO("stand-in")
  }
}
