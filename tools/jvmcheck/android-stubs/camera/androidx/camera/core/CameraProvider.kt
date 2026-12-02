package androidx.camera.core

public interface CameraProvider {
  public val availableCameraInfos: List<CameraInfo>
  public fun hasCamera(cameraSelector: CameraSelector): Boolean
}
