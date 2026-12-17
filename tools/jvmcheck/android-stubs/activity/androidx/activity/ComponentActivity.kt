// Stand-ins for androidx.activity (activity 1.8+, Kotlin sources): signatures only. ComponentActivity carries the
// overrides that fix nullability for subclasses (onCreate, onSaveInstanceState, onNewIntent, onActivityResult, …);
// the ViewModel, SavedState and menu interfaces it also implements are left out until code needs them.
package androidx.activity

import android.content.Intent
import android.content.IntentSender
import android.content.res.Configuration
import android.os.Bundle
import android.view.View
import android.view.ViewGroup
import androidx.activity.result.ActivityResultCallback
import androidx.activity.result.ActivityResultCaller
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.ActivityResultRegistry
import androidx.activity.result.ActivityResultRegistryOwner
import androidx.activity.result.contract.ActivityResultContract
import androidx.annotation.LayoutRes
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleOwner

public open class ComponentActivity() : androidx.core.app.ComponentActivity(), LifecycleOwner,
  OnBackPressedDispatcherOwner, ActivityResultRegistryOwner, ActivityResultCaller {
  public constructor(@LayoutRes contentLayoutId: Int) : this()
  final override val activityResultRegistry: ActivityResultRegistry get() = TODO("stand-in")
  override fun onCreate(savedInstanceState: Bundle?): Unit = TODO("stand-in")
  override fun onSaveInstanceState(outState: Bundle): Unit = TODO("stand-in")
  override fun setContentView(@LayoutRes layoutResID: Int): Unit = TODO("stand-in")
  override fun setContentView(view: View?): Unit = TODO("stand-in")
  override fun setContentView(view: View?, params: ViewGroup.LayoutParams?): Unit = TODO("stand-in")
  override fun addContentView(view: View?, params: ViewGroup.LayoutParams?): Unit = TODO("stand-in")
  override val lifecycle: Lifecycle get() = TODO("stand-in")
  @Deprecated("Use onBackPressedDispatcher") override fun onBackPressed(): Unit = TODO("stand-in")
  final override val onBackPressedDispatcher: OnBackPressedDispatcher get() = TODO("stand-in")
  @Deprecated("Use the Activity Result API") override fun startActivityForResult(intent: Intent, requestCode: Int): Unit = TODO("stand-in")
  @Deprecated("Use the Activity Result API") override fun startActivityForResult(intent: Intent, requestCode: Int, options: Bundle?): Unit = TODO("stand-in")
  @Deprecated("Use the Activity Result API") @Throws(IntentSender.SendIntentException::class)
  override fun startIntentSenderForResult(intent: IntentSender, requestCode: Int, fillInIntent: Intent?, flagsMask: Int, flagsValues: Int, extraFlags: Int): Unit = TODO("stand-in")
  @Deprecated("Use the Activity Result API") @Throws(IntentSender.SendIntentException::class)
  override fun startIntentSenderForResult(intent: IntentSender, requestCode: Int, fillInIntent: Intent?, flagsMask: Int, flagsValues: Int, extraFlags: Int, options: Bundle?): Unit = TODO("stand-in")
  @Deprecated("Use the Activity Result API") override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?): Unit = TODO("stand-in")
  @Deprecated("Use the Activity Result API") override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<String>, grantResults: IntArray): Unit = TODO("stand-in")
  final override fun <I, O> registerForActivityResult(contract: ActivityResultContract<I, O>, registry: ActivityResultRegistry, callback: ActivityResultCallback<O>): ActivityResultLauncher<I> = TODO("stand-in")
  final override fun <I, O> registerForActivityResult(contract: ActivityResultContract<I, O>, callback: ActivityResultCallback<O>): ActivityResultLauncher<I> = TODO("stand-in")
  override fun onConfigurationChanged(newConfig: Configuration): Unit = TODO("stand-in")
  override fun onTrimMemory(level: Int): Unit = TODO("stand-in")
  override fun onNewIntent(intent: Intent): Unit = TODO("stand-in")
  override fun onUserLeaveHint(): Unit = TODO("stand-in")
  override fun reportFullyDrawn(): Unit = TODO("stand-in")
}

public interface OnBackPressedDispatcherOwner : LifecycleOwner {
  public val onBackPressedDispatcher: OnBackPressedDispatcher
}

public class OnBackPressedDispatcher @JvmOverloads constructor(private val fallbackOnBackPressed: Runnable? = null) {
  public fun addCallback(onBackPressedCallback: OnBackPressedCallback): Unit = TODO("stand-in")
  public fun addCallback(owner: LifecycleOwner, onBackPressedCallback: OnBackPressedCallback): Unit = TODO("stand-in")
  public fun hasEnabledCallbacks(): Boolean = TODO("stand-in")
  public fun onBackPressed(): Unit = TODO("stand-in")
}

public abstract class OnBackPressedCallback(enabled: Boolean) {
  public var isEnabled: Boolean = enabled
  public fun remove(): Unit = TODO("stand-in")
  public abstract fun handleOnBackPressed()
}

public fun OnBackPressedDispatcher.addCallback(owner: LifecycleOwner? = null, enabled: Boolean = true,
  onBackPressed: OnBackPressedCallback.() -> Unit): OnBackPressedCallback = TODO("stand-in")
