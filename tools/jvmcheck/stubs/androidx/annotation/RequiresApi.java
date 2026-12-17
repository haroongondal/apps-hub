package androidx.annotation;

import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;

// Stand-in for the androidx annotation (a marker with no behaviour).
@Retention(RetentionPolicy.CLASS)
public @interface RequiresApi {
  int value() default 1;
  int api() default 1;
}
