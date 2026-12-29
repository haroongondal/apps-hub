import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, View } from 'react-native';

import { Text, useAnnounce } from './components.tsx';
import { useTheme } from './theme.tsx';
import { radius, space, touch } from './tokens.ts';
import { createDeferredDelete, DEFAULT_UNDO_MS } from './undo.ts';

/** What a screen shows when a delete fails: the item is back in the list, and nothing tries again by itself. */
export const DELETE_FAILED_MESSAGE = 'Could not delete it, so it is back in the list. Try again.';

/** The "Deleted. Undo" bar. Place it at the bottom of a screen while `useDeferredDelete().pending` is set. */
export function UndoBar({ message = 'Deleted.', undoLabel = 'Undo', onUndo }: { message?: string; undoLabel?: string; onUndo: () => void }) {
  const { c } = useTheme();
  useAnnounce(message);
  return (
    <View
      accessibilityLiveRegion="polite"
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: space.md,
        paddingStart: space.lg,
        paddingEnd: space.sm,
        minHeight: touch,
        borderRadius: radius.control,
        backgroundColor: c.text,
      }}
    >
      <Text variant="meta" style={{ color: c.bg, flex: 1 }}>
        {message}
      </Text>
      <Pressable
        onPress={() => onUndo()}
        accessibilityRole="button"
        accessibilityLabel={undoLabel}
        style={{ minHeight: touch, minWidth: touch, paddingHorizontal: space.md, alignItems: 'center', justifyContent: 'center' }}
      >
        <Text variant="bodyStrong" style={{ color: c.bg }}>
          {undoLabel}
        </Text>
      </Pressable>
    </View>
  );
}

/**
 * Deferred delete for a screen. `remove(item)` hides the item (`pending`) and runs `run(item)` after `ms`, when
 * another remove replaces it, or when the screen unmounts. `undo()` cancels it and returns the item. When `run` throws,
 * the item shows again and `error` holds DELETE_FAILED_MESSAGE (show it in a Notice) until the next remove, undo or
 * `dismissError()`; nothing retries.
 */
export function useDeferredDelete<T>(run: (item: T) => void, ms: number = DEFAULT_UNDO_MS) {
  const [pending, setPending] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const runRef = useRef(run);
  runRef.current = run;
  const controller = useMemo(
    () => createDeferredDelete<T>({ ms, run: (item) => runRef.current(item), onChange: setPending, onError: () => setError(DELETE_FAILED_MESSAGE) }),
    [ms],
  );
  useEffect(() => () => controller.flush(), [controller]);
  return {
    pending,
    error,
    dismissError: () => setError(null),
    remove: (item: T) => {
      setError(null);
      controller.schedule(item);
    },
    undo: () => {
      setError(null);
      return controller.undo();
    },
    flush: controller.flush,
    discard: controller.discard,
  };
}
