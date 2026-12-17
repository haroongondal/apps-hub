// Wave 16 fuzz: loading a design file. Mutated designs go through the Open screen's check (designPages, designName) and the editor
// page's own parseDoc (read out of packages/design-editor-engine/app.js). Neither throws anything but parseDoc's refusal, a design is
// offered only when the page would load it, and the page loads only a size it can draw (the editor's own 16 to 8000 px limit).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import vm from 'node:vm';
import { cases, mutateJson, mutateText } from '../../../../packages/app-link-contract/src/__tests__/fuzz.ts';
import { designName, designPages } from '../editor/design-intake.ts';

const APP = readFileSync(join(import.meta.dirname, '../../../../packages/design-editor-engine/app.js'), 'utf8');
const source = /\nfunction parseDoc\(text\) \{[\s\S]*?\n\}\n/.exec(APP);
assert.ok(source, 'app.js has parseDoc');
const parseDoc = vm.runInNewContext(`(${source[0].trim()})`, { JSON, Array, Error, Number }) as (text: string) => { W: unknown; H: unknown; pages: unknown[] };

const DESIGN = JSON.stringify({
  version: 2,
  W: 1080,
  H: 1920,
  pages: [
    { version: '6.0.0', objects: [{ type: 'Textbox', text: 'عید مبارک', left: 10, top: 20, fontFamily: 'Noto Naskh Arabic' }], background: '#ffffff' },
    { objects: [{ type: 'Rect', width: 100, height: 50, fill: '#ff0000' }], background: '#000000' },
  ],
});
const V1 = JSON.stringify({ W: 1200, H: 630, canvas: { objects: [], background: '#fff' } });

function load(text: string): { W: unknown; H: unknown; pages: unknown[] } | null {
  try {
    return parseDoc(text);
  } catch (e) {
    assert.ok(e instanceof Error || (typeof e === 'object' && e !== null), `parseDoc threw ${String(e)}`);
    return null;
  }
}

test('a design the Open screen offers is one the editor loads, and the editor loads only a size it can draw', () => {
  let loaded = 0;
  cases(16_501, 4000, (r) => {
    const base = r.chance(0.8) ? DESIGN : V1;
    const text = r.chance(0.6) ? JSON.stringify(mutateJson(r, mutateJson(r, JSON.parse(base)))) : mutateText(r, base, V1);
    const pages = designPages(text);
    const doc = load(text);
    if (pages !== null) {
      assert.ok(Number.isInteger(pages) && pages >= 1);
      assert.ok(doc, `the Open screen offers a design the editor refuses: ${text.slice(0, 120)}`);
      assert.equal(doc.pages.length, pages);
    }
    if (doc === null) return;
    loaded++;
    for (const side of [doc.W, doc.H]) assert.ok(typeof side === 'number' && side >= 1 && side <= 8000, `the editor would load a page ${String(side)} px wide`);
    assert.ok(Array.isArray(doc.pages) && doc.pages.length >= 1);
    assert.equal(pages, doc.pages.length, 'the Open screen refuses a design the editor loads');
  });
  assert.ok(loaded > 300, `only ${loaded} designs loaded: the fuzz must also reach the good path`);
});

test("a shared design's name never keeps a folder, control, direction or line character, or half an emoji", () => {
  cases(16_502, 3000, (r) => {
    const raw = mutateText(r, r.pick(['Eid card.json', 'پوسٹر.json', 'a/b\\c.JSON', 'Poster\u202enosj.exe', '😀'.repeat(50)]));
    const name = designName(raw);
    assert.ok(name.length > 0 && Array.from(name).length <= 80);
    assert.ok(!/[\\/]/.test(name) && !/[\u0000-\u001f\u007f-\u009f\u061c\u200b\u200e\u200f\u202a-\u202e\u2066-\u2069\u2028\u2029\ufeff\p{Cs}]/u.test(name), JSON.stringify(name));
  });
});
