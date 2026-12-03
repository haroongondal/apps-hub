import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { idsToReselect, giveIds } = createRequire(import.meta.url)('../selection.js');

const objs = ['a', 'b', 'c'].map(id => ({ id }));

test('reselect: finds the object with the same id', () => {
  assert.deepEqual(idsToReselect(['b'], objs), [objs[1]]);
});
test('reselect: an id that is gone gives nothing', () => {
  assert.deepEqual(idsToReselect(['z'], objs), []);
  assert.deepEqual(idsToReselect(['a', 'z'], objs), [objs[0]]);
});
test('reselect: keeps the order of the selected ids', () => {
  assert.deepEqual(idsToReselect(['c', 'a'], objs), [objs[2], objs[0]]);
});
test('reselect: a duplicate id is selected once', () => {
  assert.deepEqual(idsToReselect(['a', 'a'], objs), [objs[0]]);
  const twins = [{ id: 'a' }, { id: 'a' }];
  assert.deepEqual(idsToReselect(['a'], twins), [twins[0]]);
});
test('reselect: empty or missing ids select nothing', () => {
  assert.deepEqual(idsToReselect([], objs), []);
  assert.deepEqual(idsToReselect([undefined], [{}]), []);
  assert.deepEqual(idsToReselect(['a'], []), []);
});

const counter = () => { let n = 0; return () => 'n' + ++n; };
test('ids: an object without an id gets one', () => {
  assert.deepEqual(giveIds([{}, { id: '' }], counter()).map(o => o.id), ['n1', 'n2']);
});
test('ids: a duplicate on the same page gets a new one, the first keeps its id', () => {
  assert.deepEqual(giveIds([{ id: 'a' }, { id: 'a' }], counter()).map(o => o.id), ['a', 'n1']);
});
test('ids: unique ids are kept', () => {
  const objs = [{ id: 'a' }, { id: 'b' }];
  assert.deepEqual(giveIds(objs, counter()).map(o => o.id), ['a', 'b']);
});
test('ids: a made id that is taken is made again', () => {
  const ids = ['a', 'b'];
  assert.deepEqual(giveIds([{ id: 'a' }, {}], () => ids.shift()).map(o => o.id), ['a', 'b']);
});
test('ids: an empty page stays empty', () => {
  assert.deepEqual(giveIds([], counter()), []);
});

test('group: the group takes the place of its topmost member, members keep their stacking order', async () => {
  const { groupPlace } = createRequire(import.meta.url)('../selection.js');
  const [a, b, c, d] = ['a', 'b', 'c', 'd'].map(id => ({ id }));
  // c and a picked in that order, b and d not: after a and c leave, the group goes between b and d
  assert.deepEqual(groupPlace([a, b, c, d], [c, a]), { members: [a, c], at: 1 });
  assert.deepEqual(groupPlace([a, b, c, d], [a, b]), { members: [a, b], at: 0 });
  assert.deepEqual(groupPlace([a, b, c, d], [b, d]), { members: [b, d], at: 2 });
});

test('group and ungroup put things back in the layer they were in, not on top', async () => {
  const fs = await import('node:fs');
  const app = fs.readFileSync(new URL('../app.js', import.meta.url), 'utf8');
  const body = name => app.slice(app.indexOf(`function ${name}()`), app.indexOf('\n}\n', app.indexOf(`function ${name}()`)));
  assert.match(body('group'), /groupPlace\(canvas\.getObjects\(\), /);
  assert.match(body('group'), /canvas\.insertAt\(at, g\)/);
  assert.doesNotMatch(body('group'), /canvas\.add\(/);
  assert.match(body('ungroup'), /const at = canvas\.getObjects\(\)\.indexOf\(g\)/);
  assert.match(body('ungroup'), /canvas\.insertAt\(at, \.\.\.objs\)/);
  assert.doesNotMatch(body('ungroup'), /canvas\.add\(/);
});
