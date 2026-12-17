// Stand-ins for androidx.collection.SimpleArrayMap and ArrayMap: signatures only (every member throws).
package androidx.collection;

import java.util.Collection;
import java.util.Map;
import java.util.Set;

public class ArrayMap<K, V> extends SimpleArrayMap<K, V> implements Map<K, V> {
    public ArrayMap() { throw new RuntimeException("Stub!"); }
    public ArrayMap(int capacity) { throw new RuntimeException("Stub!"); }
    @Override public void putAll(Map<? extends K, ? extends V> map) { throw new RuntimeException("Stub!"); }
    @Override public Set<Entry<K, V>> entrySet() { throw new RuntimeException("Stub!"); }
    @Override public Set<K> keySet() { throw new RuntimeException("Stub!"); }
    @Override public Collection<V> values() { throw new RuntimeException("Stub!"); }
}
