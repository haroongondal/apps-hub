package android.annotation;

import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;

// Stand-in for Android's lint annotation (a marker with no behaviour).
@Retention(RetentionPolicy.CLASS)
public @interface SuppressLint {
  String[] value();
}
