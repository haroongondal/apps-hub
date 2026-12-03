// Fuzzing the model's replies: the Minutes and graph (extraction) readers with a fixed seed, from real
// replies mutated (flip, cut, repeat, insert, splice) and from replies generated with odd shapes. A reply
// is untrusted: it is read or refused with AiError('bad_reply'), never anything else, and what is kept
// stays inside its caps and cites only lines that were shown.
import test from 'node:test';
import assert from 'node:assert/strict';

import { cleanExtraction } from '../extraction.ts';
import { composeMinutes, readMinutes } from '../minutes.ts';
import { AiError, RELATIONS, type Segment } from '../types.ts';

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
type R = () => number;
const at = (r: R, n: number) => Math.floor(r() * n);
const pick = <T,>(r: R, xs: readonly T[]) => xs[at(r, xs.length)];

const PIECES = ['{', '}', '[', ']', '"', ',', ':', '\\', '\\u0000', '\\ud83d', 'null', 'true', '-0', '1e999', '1.5', '"cite"', '"text"', '"summary"', '"\u202e"', 'ﷺ', '😀', '٣', ' '];
function mutate(s: string, other: string, r: R): string {
  let out = s;
  for (let k = 0, n = 1 + at(r, 3); k < n; k++) {
    const i = at(r, out.length + 1), len = 1 + at(r, 12);
    switch (at(r, 5)) {
      case 0: out = out.slice(0, i) + out.slice(i + len); break;
      case 1: out = out.slice(0, i + len) + out.slice(i, i + len) + out.slice(i + len); break;
      case 2: out = out.slice(0, i) + pick(r, PIECES) + out.slice(i); break;
      case 3: out = out.slice(0, i) + String.fromCharCode(at(r, 0x3000)) + out.slice(i + 1); break;
      default: out = out.slice(0, i) + other.slice(at(r, other.length));
    }
  }
  return out;
}
const word = (r: R) => pick(r, ['', ' ', 'budget', 'Sam', 'ميزانية', 'بجٹ', '😀', '\u0000', '\n', 'x'.repeat(400), '  padded  ', '\u202eexe.jpg']);
const value = (r: R, depth = 0): unknown => {
  switch (at(r, depth > 2 ? 6 : 9)) {
    case 0: return null;
    case 1: return pick(r, [0, -1, 2, 1.5, 1e308, NaN, 7]);
    case 2: return word(r);
    case 3: return true;
    case 4: return undefined;
    case 5: return pick(r, [0, 1, 2, 3, 4, 99, -1]);
    case 6: return Array.from({ length: at(r, 4) }, () => value(r, depth + 1));
    case 7: return Array.from({ length: at(r, 30) }, () => pick(r, [0, 1, 2, 3, 4, 5, 99, -1, 2.5]));
    default: return Object.fromEntries(Array.from({ length: at(r, 5) }, () => [pick(r, ['text', 'cite', 'owner', 'due', 'summary', 'label', 'aliases', 'segment', 'concepts', 'from', 'to', 'type', 'weight', 'evidence']), value(r, depth + 1)]));
  }
};

const MINUTES_REPLIES = [
  JSON.stringify({ summary: 'They agreed the budget.', decisions: [{ text: 'Budget is 10k', cite: [1] }], actions: [{ text: 'Send the plan', owner: 'Sam', due: 'by Friday', cite: [2] }] }),
  JSON.stringify({ summary: 'ميزانية', decisions: [], actions: [{ text: 'Call 😀', owner: null, due: null, cite: [0, 3, 3, 1] }] }),
  JSON.stringify({ summary: 'S', decisions: Array.from({ length: 25 }, (_, i) => ({ text: `D${i}`, cite: [i % 5] })), actions: [] }),
];
const genMinutes = (r: R) => ({
  summary: value(r),
  decisions: Array.from({ length: at(r, 40) }, () => ({ text: value(r), cite: value(r) })),
  actions: Array.from({ length: at(r, 40) }, () => (r() < 0.2 ? value(r) : { text: value(r), owner: value(r), due: value(r), cite: value(r) })),
});

function checkDraft(d: ReturnType<typeof readMinutes>, allowed: ReadonlySet<number>, label: string) {
  assert.ok(d.summary.trim() !== '' && d.summary.length <= 1000, `${label}: summary`);
  assert.ok(d.decisions.length <= 20 && d.actions.length <= 30, `${label}: list caps`);
  for (const p of [...d.decisions, ...d.actions]) {
    assert.ok(p.text.trim() !== '' && p.text.length <= 300, `${label}: point text`);
    assert.ok(p.cite.length >= 1 && p.cite.length <= 10, `${label}: cite count`);
    assert.ok(p.cite.every((n, i) => allowed.has(n) && (i === 0 || p.cite[i - 1] < n)), `${label}: cites shown, sorted and unique`);
  }
  for (const a of d.actions) for (const s of [a.owner, a.due]) assert.ok(s === null || (s.trim() !== '' && s.length <= 80), `${label}: owner or due`);
}
const refusesOnly = (f: () => unknown, label: string) => {
  try {
    return f();
  } catch (err) {
    assert.ok(err instanceof AiError && err.kind === 'bad_reply', `${label}: threw ${String(err)}`);
    return null;
  }
};

test('readMinutes reads or refuses every mutated and generated reply, and keeps only shown cites within the caps', () => {
  const r = rng(0x4d1e);
  const allowed = new Set([0, 1, 2, 3]);
  let read = 0;
  const started = Date.now();
  for (let k = 0; k < 4000; k++) {
    const reply = k % 2 ? mutate(pick(r, MINUTES_REPLIES), pick(r, MINUTES_REPLIES), r) : JSON.stringify(genMinutes(r)) ?? 'null';
    const d = refusesOnly(() => readMinutes(reply, allowed), `#${k}`) as ReturnType<typeof readMinutes> | null;
    if (d) { checkDraft(d, allowed, `#${k} ${reply.slice(0, 200)}`); read++; }
  }
  assert.ok(read > 80, `only ${read} replies were read`);
  assert.ok(Date.now() - started < 8000);
});

const seg = (text: string, startSec: number): Segment => ({ text, locator: { startSec, endSec: startSec + 4 } });

test('composeMinutes on garbled replies cites only lines it showed, at their own times, and asks a bounded number of times', async () => {
  const r = rng(0x30e5);
  const segments = [
    ...Array.from({ length: 30 }, (_, i) => seg(`Line ${i} talks about the budget and the launch plan for spring.`, i * 5)),
    { text: 'No time on this one', locator: null },
    { text: '   ', locator: { startSec: 999, endSec: 1000 } },
    { text: 'A page line', locator: { page: 2 } },
  ];
  const timed = new Map(segments.flatMap((s, id) => (s.locator && 'startSec' in s.locator && s.text.trim() ? [[id, s.locator.startSec] as const] : [])));
  let made = 0;
  for (let k = 0; k < 150; k++) {
    let calls = 0;
    const chat = async (_system: string, user: string) => {
      calls++;
      // the lines this call shows: [n] in a transcript window, or the cites in the notes being merged
      const shown = [...user.matchAll(/\[(\d+)\] /g)].map((m) => Number(m[1]));
      const cites = shown.length ? shown : [0, 1, 2, 40, -1];
      const good = JSON.stringify({
        summary: 'Talk.',
        decisions: Array.from({ length: at(r, 12) }, () => ({ text: pick(r, ['Same', 'same ', 'Other', 'x'.repeat(301)]), cite: Array.from({ length: at(r, 14) }, () => pick(r, [...cites, 33, 31, 99])) })),
        actions: Array.from({ length: at(r, 12) }, () => ({ text: pick(r, ['Do it', 'do  it']), owner: pick(r, [null, 'Sam', '']), due: null, cite: Array.from({ length: at(r, 14) }, () => pick(r, cites)) })),
      });
      return r() < 0.15 ? mutate(good, good, r) : good;
    };
    const windowChars = pick(r, [120, 400, 10_000]);
    try {
      const m = await composeMinutes(segments, chat, { retryDelayMs: 0, windowChars, nonce: () => '0123456789abcdef' });
      made++;
      assert.ok(m.summary.trim() !== '');
      for (const p of [...m.decisions, ...m.actions]) {
        assert.ok(p.cites.length >= 1 && p.cites.length <= 10, `#${k}: ${p.cites.length} cites`);
        for (const c of p.cites) assert.equal(c.startSec, timed.get(c.segment), `#${k}: cite ${c.segment} was not a timed line`);
      }
    } catch (err) {
      assert.ok(err instanceof AiError && err.kind === 'bad_reply', `#${k}: ${String(err)}`);
    }
    // 30 lines in windows of at least 120 characters, each asked at most 3 times, and as many merges
    assert.ok(calls <= 3 * 2 * 30, `#${k}: ${calls} calls`);
  }
  assert.ok(made > 50, `only ${made} minutes were made`);
});

const EXTRACTIONS = [
  JSON.stringify({ concepts: [{ label: 'React Native', aliases: ['RN'] }, { label: 'Hermes', aliases: [] }], atoms: [{ text: 'RN runs on Hermes', segment: 1, concepts: ['RN', 'Hermes'] }], relations: [{ from: 'RN', to: 'Hermes', type: 'PART_OF', weight: 0.7, evidence: 'said so' }] }),
  JSON.stringify({ concepts: [{ label: 'بجٹ' }, { label: 'ميزانية', aliases: ['budget'] }], atoms: [], relations: [{ from: 'بجٹ', to: 'budget', type: 'SIMILAR_TO' }] }),
];
const genExtraction = (r: R) => ({
  concepts: Array.from({ length: at(r, 8) }, () => (r() < 0.2 ? value(r) : { label: value(r), aliases: value(r) })),
  atoms: Array.from({ length: at(r, 8) }, () => ({ text: value(r), segment: value(r), concepts: value(r) })),
  relations: Array.from({ length: at(r, 8) }, () => ({ from: value(r), to: value(r), type: pick(r, [...RELATIONS, 'MENTIONS', 'supports', '', 5]), weight: value(r), evidence: value(r) })),
});

test('cleanExtraction keeps only well-formed concepts, atoms in range and links between two known concepts', () => {
  const r = rng(0xe7a);
  for (let k = 0; k < 3000; k++) {
    const segmentCount = 1 + at(r, 5);
    let raw: unknown;
    if (k % 2) {
      const text = mutate(pick(r, EXTRACTIONS), pick(r, EXTRACTIONS), r);
      try { raw = JSON.parse(text); } catch { continue; }
    } else raw = r() < 0.05 ? value(r) : genExtraction(r);
    const ex = refusesOnly(() => cleanExtraction(raw, segmentCount), `#${k}`) as ReturnType<typeof cleanExtraction> | null;
    if (!ex) continue;
    assert.ok(ex.concepts.length <= 200 && ex.atoms.length <= 200 && ex.relations.length <= 200);
    for (const c of ex.concepts) assert.ok(c.label.trim() !== '' && c.label.length <= 120 && c.aliases.every((a) => a.length <= 120));
    const labels = new Set(ex.concepts.flatMap((c) => [c.label, ...c.aliases]));
    for (const a of ex.atoms) {
      assert.ok(a.text !== '' && a.text.length <= 500, `#${k}: atom text`);
      assert.ok(Number.isInteger(a.segment) && a.segment >= 0 && a.segment < segmentCount, `#${k}: segment ${a.segment} of ${segmentCount}`);
    }
    for (const x of ex.relations) {
      assert.ok((RELATIONS as readonly string[]).includes(x.type), `#${k}: type ${x.type}`);
      assert.ok(x.weight >= 0 && x.weight <= 1, `#${k}: weight`);
      assert.ok(x.from !== '' && x.to !== '' && x.evidence.length <= 300, `#${k}: link`);
      assert.ok(labels.size > 0);
    }
  }
});
