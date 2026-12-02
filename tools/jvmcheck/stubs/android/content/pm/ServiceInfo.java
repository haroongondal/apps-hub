package android.content.pm;

// Stand-in: Android's public fields and foreground-service type values.
public class ServiceInfo extends ComponentInfo {
  public static final int FOREGROUND_SERVICE_TYPE_DATA_SYNC = 0x00000001;
  public static final int FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK = 0x00000002;
  public static final int FOREGROUND_SERVICE_TYPE_MICROPHONE = 0x00000080;
  public static final int FOREGROUND_SERVICE_TYPE_SPECIAL_USE = 0x40000000;
  public String permission;
}
