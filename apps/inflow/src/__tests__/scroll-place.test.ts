// Home, and Settings' AI page, open where they were left when a page over them closes.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import React from 'react';
import { useScrollPlace } from '../useScrollPlace.ts';

const read = (f: string) => readFileSync(join(import.meta.dirname, '../..', f), 'utf8');

// There is no renderer in these tests, so React's hooks are stood in for: one showing of a page `content` high in a 700 high window.
function show(place: { current: { y: number } }, content: number) {
  const react = (React as unknown as Record<string, { H: unknown }>).__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE;
  react.H = { useRef: (v: unknown) => ({ current: v }), useLayoutEffect: (run: () => void) => run() };
  const keep = useScrollPlace(place, true);
  react.H = null;
  const page = {
    y: 0,
    scrollTo(y: number) {
      page.y = Math.max(0, Math.min(y, content - 700));
      keep.onScroll({ nativeEvent: { contentOffset: { y: page.y } } } as Parameters<typeof keep.onScroll>[0]);
    },
    grow(height: number) {
      content = height;
      keep.onContentSizeChange();
    },
  };
  keep.scrollRef.current = { scrollTo: (to: { y: number }) => page.scrollTo(to.y) } as unknown as typeof keep.scrollRef.current;
  keep.onContentSizeChange();
  return page;
}

test('a page goes back to its place once its rows make it high enough, and only then lets go of it', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const place = { current: { y: 0 } };
  show(place, 3000).scrollTo(900);
  const back = show(place, 1000);
  assert.equal(back.y, 300, 'as far as the short page goes');
  back.grow(3000);
  assert.equal(back.y, 900);
  assert.equal(place.current.y, 900);
  // New suggestions or a pull to refresh make it grow again: the person's own scrolling stands.
  back.scrollTo(100);
  back.grow(3400);
  assert.equal(back.y, 100);
});

test('a page that stays shorter than its place stops trying after a second, and a forgotten place opens at the top', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const place = { current: { y: 900 } };
  const page = show(place, 1000);
  t.mock.timers.tick(1000);
  page.grow(3000);
  assert.equal(page.y, 300);
  place.current = { y: 0 };
  assert.equal(show(place, 3000).y, 0);
});

test('Home keeps its place and its search through a page over it; another tab or a lock forgets both', () => {
  const app = read('App.tsx');
  assert.match(app, /<HomeScreen [^\n]*place=\{homePlace\}/);
  assert.match(app, /const forgetPlaces = useCallback\(\(\) => \{\s*homePlace\.current = \{ y: 0, query: '' \};/);
  // A tap on the tab that is already open leaves the page as it is, so its place is kept too.
  assert.match(app, /<TabBar [^\n]*if \(t !== tab\) setTab\(t\);/);
  const home = read('src/HomeScreen.tsx');
  assert.match(home, /useScrollPlace\(place, !showSuggestions && !showAutopilot\)/);
  assert.match(home, /<Screen scroll \{\.\.\.keep\} refreshing=/);
  // Without its search the page is shorter, and the place would mean another row.
  assert.match(home, /useState\(place\.current\.query\)/);
  assert.match(home, /onChangeText=\{\(q\) => \{ place\.current\.query = q; setQuery\(q\); \}\}/);
});

test("Settings' AI page keeps its place through Autopilot and Suggestions", () => {
  const settings = read('src/SettingsScreen.tsx');
  assert.match(settings, /useScrollPlace\(useRef\(\{ y: 0 \}\), sub === null\)/);
  // The list and its pages share one scroll view, so both report where it is.
  assert.equal(settings.match(/<Screen scroll \{\.\.\.keep\}>/g)?.length, 2);
  assert.doesNotMatch(settings, /<Screen scroll>/);
});
