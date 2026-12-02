// Stand-ins for androidx.activity.result.contract (activity 1.8+): the contract base class and the contracts in use.
package androidx.activity.result.contract

import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.activity.result.ActivityResult
import androidx.activity.result.IntentSenderRequest
import androidx.activity.result.PickVisualMediaRequest

public abstract class ActivityResultContract<I, O> {
  public abstract fun createIntent(context: Context, input: I): Intent
  public abstract fun parseResult(resultCode: Int, intent: Intent?): O
  public open fun getSynchronousResult(context: Context, input: I): SynchronousResult<O>? = TODO("stand-in")
  public class SynchronousResult<T>(public val value: T)
}

public class ActivityResultContracts private constructor() {
  public class StartActivityForResult : ActivityResultContract<Intent, ActivityResult>() {
    public companion object { public const val EXTRA_ACTIVITY_OPTIONS_BUNDLE: String = "androidx.activity.result.contract.extra.ACTIVITY_OPTIONS_BUNDLE" }
    override fun createIntent(context: Context, input: Intent): Intent = TODO("stand-in")
    override fun parseResult(resultCode: Int, intent: Intent?): ActivityResult = TODO("stand-in")
  }
  public class StartIntentSenderForResult : ActivityResultContract<IntentSenderRequest, ActivityResult>() {
    public companion object {
      public const val ACTION_INTENT_SENDER_REQUEST: String = "androidx.activity.result.contract.action.INTENT_SENDER_REQUEST"
      public const val EXTRA_INTENT_SENDER_REQUEST: String = "androidx.activity.result.contract.extra.INTENT_SENDER_REQUEST"
      public const val EXTRA_SEND_INTENT_EXCEPTION: String = "androidx.activity.result.contract.extra.SEND_INTENT_EXCEPTION"
    }
    override fun createIntent(context: Context, input: IntentSenderRequest): Intent = TODO("stand-in")
    override fun parseResult(resultCode: Int, intent: Intent?): ActivityResult = TODO("stand-in")
  }
  public class RequestMultiplePermissions : ActivityResultContract<Array<String>, Map<String, @JvmSuppressWildcards Boolean>>() {
    public companion object {
      public const val ACTION_REQUEST_PERMISSIONS: String = "androidx.activity.result.contract.action.REQUEST_PERMISSIONS"
      public const val EXTRA_PERMISSIONS: String = "androidx.activity.result.contract.extra.PERMISSIONS"
      public const val EXTRA_PERMISSION_GRANT_RESULTS: String = "androidx.activity.result.contract.extra.PERMISSION_GRANT_RESULTS"
    }
    override fun createIntent(context: Context, input: Array<String>): Intent = TODO("stand-in")
    override fun getSynchronousResult(context: Context, input: Array<String>): SynchronousResult<Map<String, Boolean>>? = TODO("stand-in")
    override fun parseResult(resultCode: Int, intent: Intent?): Map<String, Boolean> = TODO("stand-in")
  }
  public class RequestPermission : ActivityResultContract<String, Boolean>() {
    override fun createIntent(context: Context, input: String): Intent = TODO("stand-in")
    override fun parseResult(resultCode: Int, intent: Intent?): Boolean = TODO("stand-in")
    override fun getSynchronousResult(context: Context, input: String): SynchronousResult<Boolean>? = TODO("stand-in")
  }
  public open class CreateDocument(private val mimeType: String) : ActivityResultContract<String, Uri?>() {
    @Deprecated("Use the constructor that takes a mime type") public constructor() : this("*/*")
    override fun createIntent(context: Context, input: String): Intent = TODO("stand-in")
    final override fun getSynchronousResult(context: Context, input: String): SynchronousResult<Uri?>? = TODO("stand-in")
    final override fun parseResult(resultCode: Int, intent: Intent?): Uri? = TODO("stand-in")
  }
  public open class OpenDocument : ActivityResultContract<Array<String>, Uri?>() {
    override fun createIntent(context: Context, input: Array<String>): Intent = TODO("stand-in")
    final override fun getSynchronousResult(context: Context, input: Array<String>): SynchronousResult<Uri?>? = TODO("stand-in")
    final override fun parseResult(resultCode: Int, intent: Intent?): Uri? = TODO("stand-in")
  }
  public open class GetContent : ActivityResultContract<String, Uri?>() {
    override fun createIntent(context: Context, input: String): Intent = TODO("stand-in")
    final override fun getSynchronousResult(context: Context, input: String): SynchronousResult<Uri?>? = TODO("stand-in")
    final override fun parseResult(resultCode: Int, intent: Intent?): Uri? = TODO("stand-in")
  }
  public open class PickVisualMedia : ActivityResultContract<PickVisualMediaRequest, Uri?>() {
    public companion object {
      @JvmStatic public fun isPhotoPickerAvailable(context: Context): Boolean = TODO("stand-in")
    }
    public sealed interface VisualMediaType
    public object ImageOnly : VisualMediaType
    public object VideoOnly : VisualMediaType
    public object ImageAndVideo : VisualMediaType
    public class SingleMimeType(public val mimeType: String) : VisualMediaType
    override fun createIntent(context: Context, input: PickVisualMediaRequest): Intent = TODO("stand-in")
    final override fun getSynchronousResult(context: Context, input: PickVisualMediaRequest): SynchronousResult<Uri?>? = TODO("stand-in")
    final override fun parseResult(resultCode: Int, intent: Intent?): Uri? = TODO("stand-in")
  }
}
