// Stand-ins for camera-lifecycle and camera-core's Kotlin sources (androidx/androidx main): signatures only.
package androidx.camera.lifecycle

import android.content.Context
import androidx.annotation.MainThread
import androidx.camera.core.Camera
import androidx.camera.core.CameraInfo
import androidx.camera.core.CameraProvider
import androidx.camera.core.CameraSelector
import androidx.camera.core.UseCase
import androidx.camera.core.UseCaseGroup
import androidx.lifecycle.LifecycleOwner
import com.google.common.util.concurrent.ListenableFuture

public class ProcessCameraProvider private constructor() : CameraProvider {
  public fun isBound(useCase: UseCase): Boolean = TODO("stand-in")
  @MainThread public fun unbind(vararg useCases: UseCase?): Unit = TODO("stand-in")
  @MainThread public fun unbindAll(): Unit = TODO("stand-in")
  @MainThread public fun bindToLifecycle(lifecycleOwner: LifecycleOwner, cameraSelector: CameraSelector, vararg useCases: UseCase?): Camera = TODO("stand-in")
  @MainThread public fun bindToLifecycle(lifecycleOwner: LifecycleOwner, cameraSelector: CameraSelector, useCaseGroup: UseCaseGroup): Camera = TODO("stand-in")
  override val availableCameraInfos: List<CameraInfo> get() = TODO("stand-in")
  override fun hasCamera(cameraSelector: CameraSelector): Boolean = TODO("stand-in")
  public fun shutdownAsync(): ListenableFuture<Void> = TODO("stand-in")
  public companion object {
    @JvmStatic public fun getInstance(context: Context): ListenableFuture<ProcessCameraProvider> = TODO("stand-in")
  }
}
