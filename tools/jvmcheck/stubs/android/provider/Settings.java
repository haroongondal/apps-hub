package android.provider;

import android.content.ContentResolver;

// Stand-in: signatures only (constants carry Android's real values). Reading a setting throws.
public final class Settings {
  public static final String ACTION_SETTINGS = "android.settings.SETTINGS";
  public static final String ACTION_APPLICATION_DETAILS_SETTINGS = "android.settings.APPLICATION_DETAILS_SETTINGS";
  public static final String ACTION_ACCESSIBILITY_SETTINGS = "android.settings.ACCESSIBILITY_SETTINGS";
  public static final String ACTION_NOTIFICATION_LISTENER_SETTINGS = "android.settings.ACTION_NOTIFICATION_LISTENER_SETTINGS";
  public static final String ACTION_NOTIFICATION_LISTENER_DETAIL_SETTINGS = "android.settings.NOTIFICATION_LISTENER_DETAIL_SETTINGS";
  public static final String EXTRA_NOTIFICATION_LISTENER_COMPONENT_NAME = "android.provider.extra.NOTIFICATION_LISTENER_COMPONENT_NAME";
  public static final String EXTRA_APP_PACKAGE = "android.provider.extra.APP_PACKAGE";
  private Settings() {}

  public static final class Secure {
    public static final String ENABLED_ACCESSIBILITY_SERVICES = "enabled_accessibility_services";
    public static final String ANDROID_ID = "android_id";
    private Secure() {}
    public static String getString(ContentResolver resolver, String name) { throw jvmcheck.Stubs.called(); }
    public static int getInt(ContentResolver cr, String name, int def) { throw jvmcheck.Stubs.called(); }
  }

  public static final class Global {
    private Global() {}
    public static String getString(ContentResolver resolver, String name) { throw jvmcheck.Stubs.called(); }
    public static int getInt(ContentResolver cr, String name, int def) { throw jvmcheck.Stubs.called(); }
  }
}
