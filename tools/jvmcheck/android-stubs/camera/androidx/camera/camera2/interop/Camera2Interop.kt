// Stand-ins for camera-camera2's interop API: signatures only.
package androidx.camera.camera2.interop

import android.hardware.camera2.CameraCaptureSession
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraDevice
import android.hardware.camera2.CaptureRequest
import androidx.annotation.RequiresOptIn
import androidx.camera.core.CameraInfo
import androidx.camera.core.CameraSelector
import androidx.camera.core.ExtendableBuilder

@Retention(AnnotationRetention.BINARY)
@RequiresOptIn
public annotation class ExperimentalCamera2Interop

public class Camera2Interop private constructor() {
  public companion object {
    @JvmStatic public fun getCameraId(cameraInfo: CameraInfo): String = TODO("stand-in")
    @JvmStatic public fun getCameraCharacteristics(cameraInfo: CameraInfo): CameraCharacteristics = TODO("stand-in")
    @JvmStatic public fun getCameraSelectorFromCameraId(cameraId: String): CameraSelector = TODO("stand-in")
  }
  @ExperimentalCamera2Interop
  public class Extender<T>(private var baseBuilder: ExtendableBuilder<T>) {
    public fun <ValueT> setCaptureRequestOption(key: CaptureRequest.Key<ValueT>, value: ValueT): Extender<T> = TODO("stand-in")
    public fun setDeviceStateCallback(stateCallback: CameraDevice.StateCallback): Extender<T> = TODO("stand-in")
    public fun setSessionStateCallback(stateCallback: CameraCaptureSession.StateCallback): Extender<T> = TODO("stand-in")
    public fun setSessionCaptureCallback(captureCallback: CameraCaptureSession.CaptureCallback): Extender<T> = TODO("stand-in")
  }
}

@ExperimentalCamera2Interop
public class Camera2CameraInfo private constructor() {
  public fun <T> getCameraCharacteristic(key: CameraCharacteristics.Key<T>): T? = TODO("stand-in")
  public fun getCameraId(): String = TODO("stand-in")
  public companion object {
    @JvmStatic public fun from(cameraInfo: CameraInfo): Camera2CameraInfo = TODO("stand-in")
  }
}
