// Fuzzing what other apps and the model hand Nexus, with a fixed seed: the share inbox manifest and its
// classification (names, MIME types and sniffed kinds that disagree, sizes at the caps), shared text, and
// the receipt reply. Nothing may throw; what is accepted keeps its rules.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  AUDIO_EXTS,
  classifyShared,
  isSafeLink,
  MAX_IMAGE_BYTES,
  MAX_ITEMS,
  MAX_TEXT,
  MAX_UPLOAD_BYTES,
  parseInbox,
  type SharedFile,
  type Sniffed,
} from '../nexus/share-intake.ts';
import { isRealDay, MAX_MERCHANT, MAX_MINOR, parseReceiptReply } from '../nexus/receipt-parse.ts';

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

const SNIFFED: Sniffed[] = ['pdf', 'jpeg', 'png', 'webp', 'heic', 'gif', 'ogg', 'mp3', 'wav', 'flac', 'mp4', 'webm', '3gp', 'amr', 'aac', 'unknown'];
const MIMES = ['application/pdf', 'APPLICATION/PDF; charset=x', 'image/jpeg', 'image/*', 'image/gif', 'audio/mp4', 'audio/*', 'audio/amr', 'application/ogg', 'video/mp4', 'text/plain', 'application/octet-stream', '', '*/*', 'image', '/pdf', 'audio/mpeg;x=video/mp4'];
const NAMES = ['scan.pdf', '', '.', '...hidden', 'a/b/../c.jpg', 'C:\\x\\y.png', 'gpj.exe\u202e', '\u0000\u0007bell', 'ملف.pdf', 'فائل.m4a', '😀'.repeat(60) + '.jpeg', 'x'.repeat(500), '  spaced  ', '\u2066iso\u2069.mp3'];
const SIZES = [0, -1, 1, 1024, MAX_UPLOAD_BYTES, MAX_UPLOAD_BYTES + 1, MAX_IMAGE_BYTES, MAX_IMAGE_BYTES + 1, 100 * 1024 * 1024, 1e300, NaN, Infinity, 2.5];
const TEXTS = ['', ' ', 'https://example.com', 'see https://example.com/a?b=1).', 'http://' + '.'.repeat(5000) + 'x', 'https://evil.com@good.com/x', 'https://-x.com', 'https://ex\u202eample.com',
  'two https://a.com and https://b.com', 'javascript:alert(1)', 'ftp://x', 'x'.repeat(MAX_TEXT + 1), 'x'.repeat(MAX_TEXT), 'ملاحظة\u0000\u0008', 'https://' + 'a'.repeat(70000), '\u0001\u0002'];

const genManifest = (r: R) => {
  const files = Array.from({ length: at(r, 14) }, () => {
    if (r() < 0.05) return pick(r, [null, 7, 'x', []]);
    const f: Record<string, unknown> = {
      file: pick(r, ['0', '9', '10', '99', '100', '../x', '', null, 3, '01']),
      name: pick(r, [...NAMES, null, 5]),
      mime: pick(r, [...MIMES, null]),
      sniffed: pick(r, [...SNIFFED, 'exe', null]),
      size: pick(r, [...SIZES, '12', null]),
      refused: pick(r, [null, null, null, 'too-big', 'share-too-big', 'unreadable', 'not-allowed', 'nope', undefined]),
    };
    if (r() < 0.1) delete f[pick(r, Object.keys(f))];
    return f;
  });
  return {
    v: r() < 0.95 ? 1 : pick(r, [2, '1', null]),
    createdAt: pick(r, [0, 1_700_000_000_000, NaN, -1, '0']),
    text: r() < 0.5 ? pick(r, [...TEXTS, null, 3]) : null,
    subject: r() < 0.3 ? pick(r, ['Title', '', '\u0000', 'x'.repeat(2000), 'https://example.com', null]) : null,
    count: pick(r, [files.length, 0, 10, 11, -1, NaN]),
    files,
  };
};
function mutate(s: string, r: R): string {
  let out = s;
  for (let k = 0, n = 1 + at(r, 3); k < n; k++) {
    const i = at(r, out.length + 1);
    switch (at(r, 4)) {
      case 0: out = out.slice(0, i) + out.slice(i + 1 + at(r, 8)); break;
      case 1: out = out.slice(0, i) + pick(r, ['{', '}', '[', ']', '"', ',', 'null', '1e999', '"\\u0000"', '"pdf"', '"0"']) + out.slice(i); break;
      case 2: out = out.slice(0, i) + String.fromCharCode(at(r, 0x2100)) + out.slice(i + 1); break;
      default: out = out.slice(0, i) + out.slice(i, i + 20) + out.slice(i);
    }
  }
  return out;
}

const CONTROL = /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/;

test('the share inbox manifest is read or dropped, and its classification keeps the intake rules', () => {
  const r = rng(0x1a7e);
  const started = Date.now();
  let accepted = 0;
  for (let k = 0; k < 3000; k++) {
    const json = JSON.stringify(genManifest(r));
    const text = k % 3 === 0 ? mutate(json, r) : json;
    const p = parseInbox(text);
    if (!p) continue;
    const label = `#${k} ${text.slice(0, 300)}`;
    assert.ok(p.files.length <= MAX_ITEMS, label);
    for (const f of p.files) {
      assert.ok(f.file === null || /^\d{1,2}$/.test(f.file), `${label}: file ${f.file}`);
      assert.ok(Number.isFinite(f.size), label);
      assert.ok(SNIFFED.includes(f.sniffed), label);
      assert.ok(!CONTROL.test(f.name) && f.name.trim() !== '' && Array.from(f.name).length <= 80, `${label}: name ${JSON.stringify(f.name)}`);
      assert.ok(f.file !== null || f.refused !== null, label);
    }
    const entries = classifyShared(p);
    if (p.count > MAX_ITEMS) assert.equal(entries.length, 1, label);
    const fromText = p.count <= MAX_ITEMS && entries.length > p.files.length ? 1 : 0;
    for (const [n, e] of entries.entries()) {
      assert.ok(typeof e.label === 'string' && typeof e.name === 'string', label);
      if (!e.ok) { assert.ok(e.reason.length > 0, label); continue; }
      accepted++;
      if (e.kind === 'link') {
        assert.ok(isSafeLink(e.url) && /^https?:\/\//i.test(e.url), `${label}: link ${e.url}`);
        continue;
      }
      if (e.kind === 'note') {
        assert.ok(!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(e.text) && e.text.trim() !== '', `${label}: note text`);
        continue;
      }
      const f: SharedFile = p.files[n - fromText];
      assert.equal(e.file, f.file, label);
      assert.ok(f && f.refused === null && f.size > 0 && f.size === e.size, `${label}: accepted file`);
      const said = f.mime.toLowerCase().split(';')[0].trim();
      assert.ok(!said.startsWith('video/'), `${label}: a video was accepted`);
      if (e.kind === 'pdf') assert.equal(f.sniffed, 'pdf', label);
      if (e.kind === 'image') assert.ok(['jpeg', 'png', 'webp', 'heic'].includes(f.sniffed) && f.size <= MAX_IMAGE_BYTES, label);
      if (e.kind === 'audio') {
        assert.ok(AUDIO_EXTS.includes(e.ext), label);
        assert.ok(!['amr', 'aac', '3gp', 'gif', 'unknown'].includes(f.sniffed), `${label}: audio from ${f.sniffed}`);
        assert.ok(e.ext === 'm4a' || f.size <= MAX_UPLOAD_BYTES, `${label}: audio over 25 MB not m4a`);
      }
      // the MIME type the other app gave must not contradict the bytes
      if (said === 'application/pdf') assert.equal(e.kind, 'pdf', label);
      if (said.startsWith('image/')) assert.equal(e.kind, 'image', label);
      if (said.startsWith('audio/') || said === 'application/ogg') assert.equal(e.kind, 'audio', label);
    }
  }
  assert.ok(accepted > 300, `only ${accepted} accepted`);
  assert.ok(Date.now() - started < 8000, 'bounded');
});

const RECEIPTS = [
  '{"amount": 12.5, "date": "2026-11-02", "merchant": "Corner Shop", "warrantyEnd": null}',
  '```json\n{"amount": "1,234.56", "date": "2024-02-29", "merchant": "متجر 😀", "warrantyEnd": "2026-02-28"}\n```',
  'Here it is: {"amount": "7", "date": "2025-12-31", "merchant": "  Shop\\u0000\\n name  ", "warrantyEnd": "2025-12-31"} thanks {"amount": 1}',
];
test('the receipt reply is read or refused, never throws, and a receipt keeps its rules', () => {
  const r = rng(0x5ec7);
  const now = new Date(2026, 11, 3, 12).getTime();
  const started = Date.now();
  let ok = 0;
  for (let k = 0; k < 5000; k++) {
    let text = pick(r, RECEIPTS);
    for (let j = 0, n = at(r, 4); j < n; j++) {
      const i = at(r, text.length + 1);
      text = pick(r, [
        () => text.slice(0, i) + text.slice(i + 1 + at(r, 6)),
        () => text.slice(0, i) + pick(r, ['{', '}', '"', '\\', '\\"', '1e309', '-1', '0.001', '"2026-12-04"', '"2026-12-05"', '"1999-12-31"', '"2026-02-30"', 'null', '[]']) + text.slice(i),
        () => text.slice(0, i) + pick(r, RECEIPTS) + text.slice(i),
        // each unclosed brace rescans the rest of the reply, which is capped at 8,000 characters (about 140 ms at worst)
        () => text + '{'.repeat(at(r, 300)),
      ])();
    }
    const res = parseReceiptReply(text, now);
    if (!res.ok) { assert.ok(res.reason.length > 0); continue; }
    ok++;
    const { amountMinor, date, merchant, warrantyEnd } = res.receipt;
    const label = `#${k} ${text.slice(0, 200)}`;
    assert.ok(Number.isInteger(amountMinor) && amountMinor > 0 && amountMinor <= MAX_MINOR, `${label}: amount ${amountMinor}`);
    assert.ok(isRealDay(date) && date <= '2026-12-04', `${label}: date ${date}`);
    assert.ok(merchant !== '' && merchant.length <= MAX_MERCHANT && !/[\u0000-\u001f\u007f-\u009f]/.test(merchant), `${label}: merchant`);
    if (warrantyEnd !== undefined) assert.ok(isRealDay(warrantyEnd) && warrantyEnd > date, `${label}: warranty`);
  }
  assert.ok(ok > 500, `only ${ok} read`);
  assert.ok(Date.now() - started < 8000, 'bounded');
});
