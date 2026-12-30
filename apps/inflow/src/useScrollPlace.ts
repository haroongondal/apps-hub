import { useLayoutEffect, useRef, type RefObject } from 'react';
import type { NativeScrollEvent, NativeSyntheticEvent, ScrollView } from 'react-native';

/**
 * Props for a scrolling Screen that goes back to `place` each time it is shown, and keeps `place` up to date.
 * The page is short until its rows are read, so in its first second it scrolls again each time it grows, until it is there.
 */
export function useScrollPlace(place: RefObject<{ y: number }>, shown: boolean) {
  const scrollRef = useRef<ScrollView>(null);
  const returnTo = useRef(0);
  // Before the page's first size arrives: a page that is already full sends only that one.
  useLayoutEffect(() => {
    if (!shown) return;
    returnTo.current = place.current.y;
    const t = setTimeout(() => { returnTo.current = 0; }, 1000);
    return () => clearTimeout(t);
  }, [place, shown]);
  return {
    scrollRef,
    onScroll: (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      place.current.y = e.nativeEvent.contentOffset.y;
      if (place.current.y >= returnTo.current - 1) returnTo.current = 0;
    },
    onContentSizeChange: () => {
      if (returnTo.current > 0) scrollRef.current?.scrollTo({ y: returnTo.current, animated: false });
    },
  };
}
