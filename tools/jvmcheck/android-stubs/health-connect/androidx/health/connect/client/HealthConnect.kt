// Stand-ins for androidx.health.connect.client (connect-client 1.1, Kotlin sources): the API Inflow reads with,
// signatures only. Experimental (medical, matchmaking, device) APIs are left out.
package androidx.health.connect.client

import android.content.Context
import androidx.activity.result.contract.ActivityResultContract
import androidx.health.connect.client.aggregate.AggregationResult
import androidx.health.connect.client.records.Record
import androidx.health.connect.client.request.AggregateRequest
import androidx.health.connect.client.request.ReadRecordsRequest
import androidx.health.connect.client.response.ReadRecordsResponse
import kotlin.reflect.KClass

public interface HealthConnectClient {
  public val permissionController: PermissionController
  public suspend fun insertRecords(records: List<Record>): Any
  public suspend fun deleteRecords(recordType: KClass<out Record>, recordIdsList: List<String>, clientRecordIdsList: List<String>)
  public suspend fun <T : Record> readRecords(request: ReadRecordsRequest<T>): ReadRecordsResponse<T>
  public suspend fun aggregate(request: AggregateRequest): AggregationResult
  public companion object {
    public const val DEFAULT_PROVIDER_PACKAGE_NAME: String = "com.google.android.apps.healthdata"
    public const val SDK_UNAVAILABLE: Int = 1
    public const val SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED: Int = 2
    public const val SDK_AVAILABLE: Int = 3
    @JvmOverloads @JvmStatic
    public fun getSdkStatus(context: Context, providerPackageName: String = DEFAULT_PROVIDER_PACKAGE_NAME): Int = TODO("stand-in")
    @JvmOverloads @JvmStatic
    public fun getOrCreate(context: Context, providerPackageName: String = DEFAULT_PROVIDER_PACKAGE_NAME): HealthConnectClient = TODO("stand-in")
  }
}

public interface PermissionController {
  public suspend fun getGrantedPermissions(): Set<String>
  public suspend fun revokeAllPermissions()
  public companion object {
    @JvmStatic @JvmOverloads
    public fun createRequestPermissionResultContract(providerPackageName: String = HealthConnectClient.DEFAULT_PROVIDER_PACKAGE_NAME): ActivityResultContract<Set<String>, Set<String>> = TODO("stand-in")
  }
}
