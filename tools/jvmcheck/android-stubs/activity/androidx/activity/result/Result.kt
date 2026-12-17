// Stand-ins for androidx.activity.result (activity 1.8+, Kotlin sources): signatures only.
package androidx.activity.result

import android.app.PendingIntent
import android.content.Intent
import android.content.IntentSender
import android.os.Bundle
import android.os.Parcel
import android.os.Parcelable
import androidx.activity.result.contract.ActivityResultContract
import androidx.activity.result.contract.ActivityResultContracts.PickVisualMedia.ImageAndVideo
import androidx.activity.result.contract.ActivityResultContracts.PickVisualMedia.VisualMediaType
import androidx.annotation.MainThread
import androidx.core.app.ActivityOptionsCompat
import androidx.lifecycle.LifecycleOwner

public class ActivityResult(public val resultCode: Int, public val data: Intent?) : Parcelable {
  override fun writeToParcel(dest: Parcel, flags: Int): Unit = TODO("stand-in")
  override fun describeContents(): Int = TODO("stand-in")
  public companion object {
    @JvmStatic public fun resultCodeToString(resultCode: Int): String = TODO("stand-in")
    @JvmField public val CREATOR: Parcelable.Creator<ActivityResult> = TODO("stand-in")
  }
}
public operator fun ActivityResult.component1(): Int = TODO("stand-in")
public operator fun ActivityResult.component2(): Intent? = TODO("stand-in")

public fun interface ActivityResultCallback<O> {
  public fun onActivityResult(result: O)
}

public abstract class ActivityResultLauncher<I> {
  public open fun launch(input: I): Unit = TODO("stand-in")
  public abstract fun launch(input: I, options: ActivityOptionsCompat?)
  @MainThread public abstract fun unregister()
  public abstract val contract: ActivityResultContract<I, *>
}
public fun ActivityResultLauncher<Void?>.launch(options: ActivityOptionsCompat? = null): Unit = TODO("stand-in")
@JvmName("launchUnit") public fun ActivityResultLauncher<Unit>.launch(options: ActivityOptionsCompat? = null): Unit = TODO("stand-in")

public interface ActivityResultCaller {
  public fun <I, O> registerForActivityResult(contract: ActivityResultContract<I, O>, callback: ActivityResultCallback<O>): ActivityResultLauncher<I>
  public fun <I, O> registerForActivityResult(contract: ActivityResultContract<I, O>, registry: ActivityResultRegistry, callback: ActivityResultCallback<O>): ActivityResultLauncher<I>
}
public fun <I, O> ActivityResultCaller.registerForActivityResult(contract: ActivityResultContract<I, O>, input: I,
  registry: ActivityResultRegistry, callback: (O) -> Unit): ActivityResultLauncher<Unit> = TODO("stand-in")
public fun <I, O> ActivityResultCaller.registerForActivityResult(contract: ActivityResultContract<I, O>, input: I,
  callback: (O) -> Unit): ActivityResultLauncher<Unit> = TODO("stand-in")

public interface ActivityResultRegistryOwner {
  public val activityResultRegistry: ActivityResultRegistry
}

public abstract class ActivityResultRegistry {
  @MainThread public abstract fun <I, O> onLaunch(requestCode: Int, contract: ActivityResultContract<I, O>, input: I, options: ActivityOptionsCompat?)
  public fun <I, O> register(key: String, lifecycleOwner: LifecycleOwner, contract: ActivityResultContract<I, O>, callback: ActivityResultCallback<O>): ActivityResultLauncher<I> = TODO("stand-in")
  public fun <I, O> register(key: String, contract: ActivityResultContract<I, O>, callback: ActivityResultCallback<O>): ActivityResultLauncher<I> = TODO("stand-in")
  public fun onSaveInstanceState(outState: Bundle): Unit = TODO("stand-in")
  public fun onRestoreInstanceState(savedInstanceState: Bundle?): Unit = TODO("stand-in")
  @MainThread public fun dispatchResult(requestCode: Int, resultCode: Int, data: Intent?): Boolean = TODO("stand-in")
  @MainThread public fun <O> dispatchResult(requestCode: Int, result: O): Boolean = TODO("stand-in")
}

public class IntentSenderRequest internal constructor(public val intentSender: IntentSender, public val fillInIntent: Intent? = null,
  public val flagsMask: Int = 0, public val flagsValues: Int = 0) : Parcelable {
  override fun describeContents(): Int = TODO("stand-in")
  override fun writeToParcel(dest: Parcel, flags: Int): Unit = TODO("stand-in")
  public class Builder(private val intentSender: IntentSender) {
    public constructor(pendingIntent: PendingIntent) : this(pendingIntent.intentSender)
    public fun setFillInIntent(fillInIntent: Intent?): Builder = TODO("stand-in")
    public fun setFlags(values: Int, mask: Int): Builder = TODO("stand-in")
    public fun build(): IntentSenderRequest = TODO("stand-in")
  }
  public companion object {
    @JvmField public val CREATOR: Parcelable.Creator<IntentSenderRequest> = TODO("stand-in")
  }
}

public class PickVisualMediaRequest internal constructor() {
  public var mediaType: VisualMediaType = ImageAndVideo
    internal set
  public class Builder {
    public fun setMediaType(mediaType: VisualMediaType): Builder = TODO("stand-in")
    public fun build(): PickVisualMediaRequest = TODO("stand-in")
  }
}
public fun PickVisualMediaRequest(mediaType: VisualMediaType = ImageAndVideo): PickVisualMediaRequest = TODO("stand-in")
