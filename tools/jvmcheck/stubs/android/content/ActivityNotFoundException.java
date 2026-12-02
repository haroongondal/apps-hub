package android.content;

// Real class shape: a RuntimeException with the two usual constructors.
public class ActivityNotFoundException extends RuntimeException {
  public ActivityNotFoundException() { super(); }
  public ActivityNotFoundException(String name) { super(name); }
}
