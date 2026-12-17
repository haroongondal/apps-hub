import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

// parseDoc is the page's one check on a design file (Open, the autosave and undo); it lives in app.js, which needs a page to run,
// so the function is read out of the file and run alone.
const app = fs.readFileSync(new URL('../app.js', import.meta.url), 'utf8');
const parseDoc = vm.runInNewContext(`(${/\nfunction parseDoc\(text\) \{[\s\S]*?\n\}\n/.exec(app)[0].trim()})`, { JSON, Array, Error, Number });
const doc = (W, H) => JSON.stringify({ W, H, pages: [{ objects: [] }] });

test('parseDoc reads v2 and v1 designs', () => {
  assert.equal(parseDoc(doc(1080, 1920)).pages.length, 1);
  assert.deepEqual([...parseDoc(JSON.stringify({ W: 1200, H: 630, canvas: { objects: [] } })).pages], [{ objects: [] }]);
});

test('parseDoc refuses a page size the editor cannot set (1 to 8000 px), a size that is not a number, a page that is a list, and no object at all', () => {
  assert.equal(parseDoc(doc(8000, 1)).W, 8000);
  for (const [W, H] of [[8001, 100], [100, Number.MAX_SAFE_INTEGER], [0.5, 100], ['500', 500], [true, 500], [[500], 500], [500, null]]) {
    assert.throws(() => parseDoc(doc(W, H)), /not a design file/, `${JSON.stringify(W)} x ${JSON.stringify(H)}`);
  }
  assert.throws(() => parseDoc('{"W":1e999,"H":100,"pages":[{}]}'), /not a design file/);
  for (const text of ['null', '7', '"x"', '[]']) assert.throws(() => parseDoc(text), /not a design file/, text);
  assert.throws(() => parseDoc(JSON.stringify({ W: 100, H: 100, pages: [{ objects: [] }, []] })), /not a design file/, 'a page that is a list');
});
