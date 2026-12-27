import assert from 'node:assert/strict';
import { test } from 'node:test';

import { AiError } from '@apps-hub/knowledge-core';

import type { ImageFile } from '../nexus/hub-ai.ts';
import type { HubState } from '../nexus/hub-state.ts';
import {
  cleanPageText,
  isCardScan,
  makeScanSearchable,
  needsConsent,
  SCAN_TEXT_PROMPT,
  scanBody,
  scanSegments,
  scanTextLine,
  type ScanTextPage,
} from '../nexus/scan-text.ts';

const page = (pageId: string, extra: Partial<ScanTextPage> = {}): ScanTextPage => ({ pageId, kind: 'page', ocrState: 'pending', ...extra });

function fake(o: { pages?: ScanTextPage[]; keptOut?: boolean[]; state?: HubState; read?: (f: ImageFile) => Promise<string>; missing?: string[] } = {}) {
  const pages = (o.pages ?? [page('a'), page('b')]).map((p) => ({ ...p }));
  const text = new Map<string, string>();
  const keptOut = [...(o.keptOut ?? [])];
  const calls: string[] = [];
  const sent: string[] = [];
  let body: string | null = null;
  return {
    calls,
    sent,
    body: () => body,
    deps: {
      keptOut: async () => (calls.push('keep out'), keptOut.length ? (keptOut.shift() as boolean) : false),
      hubState: async () => (calls.push('hub'), o.state ?? 'ready'),
      pages: async () => pages.map((p) => ({ ...p })),
      file: (pageId: string) => (o.missing?.includes(pageId) ? null : { uri: `file:///s/pages/${pageId}.jpg`, size: 100 }),
      read: async (f: ImageFile) => {
        sent.push(f.uri);
        return o.read ? o.read(f) : `text of ${f.uri.slice(-5, -4)}`;
      },
      savePage: async (pageId: string, t: string) => {
        calls.push(`save ${pageId}`);
        text.set(pageId, t);
        pages.find((p) => p.pageId === pageId)!.ocrState = 'done';
      },
      texts: async () => pages.map((p) => text.get(p.pageId) ?? ''),
      setBody: async (t: string) => {
        calls.push('body');
        body = t;
      },
      enqueue: async () => void calls.push('enqueue'),
    },
  };
}

test('the prompt asks for the exact text in its own language and script, and nothing else', () => {
  assert.match(SCAN_TEXT_PROMPT, /exactly/);
  assert.match(SCAN_TEXT_PROMPT, /original language and script/);
  assert.match(SCAN_TEXT_PROMPT, /Do not translate/);
  assert.match(SCAN_TEXT_PROMPT, /text only/);
});

test('page text keeps Urdu and Arabic as they are and loses only a code fence and Windows line ends', () => {
  assert.equal(cleanPageText('```\r\nبجلی کا بل\r\nTotal 1,200\r\n```'), 'بجلی کا بل\nTotal 1,200');
  assert.equal(cleanPageText('  مرحبا  '), 'مرحبا');
  assert.equal(cleanPageText(''), '');
});

test('segments cite each page with text by its page number, and the body lays the pages out like a PDF', () => {
  const texts = ['first', '', 'third'];
  assert.deepEqual(scanSegments(texts), [
    { text: 'first', locator: { page: 1 } },
    { text: 'third', locator: { page: 3 } },
  ]);
  assert.equal(scanBody(texts), 'first\n\nthird');
  assert.deepEqual(scanSegments(['', ' ']), []);
});

test('each page is read in order, saved at once, then the search text is written and the scan is queued', async () => {
  const f = fake();
  const r = await makeScanSearchable(f.deps);
  assert.deepEqual(r, { kind: 'done', read: 2 });
  assert.deepEqual(f.sent, ['file:///s/pages/a.jpg', 'file:///s/pages/b.jpg']);
  assert.equal(f.body(), 'text of a\n\ntext of b');
  assert.deepEqual(f.calls, ['keep out', 'hub', 'keep out', 'keep out', 'save a', 'keep out', 'keep out', 'save b', 'body', 'enqueue']);
});

test('a kept-out scan is refused before anything is read or sent', async () => {
  const f = fake({ keptOut: [true] });
  assert.deepEqual(await makeScanSearchable(f.deps), { kind: 'kept-out' });
  assert.deepEqual(f.sent, []);
  assert.deepEqual(f.calls, ['keep out']);
});

test('keeping the scan out mid-run stops before the next page and keeps nothing more', async () => {
  const f = fake({ keptOut: [false, false, false, true] });
  assert.deepEqual(await makeScanSearchable(f.deps), { kind: 'kept-out' });
  assert.deepEqual(f.sent, ['file:///s/pages/a.jpg']);
  assert.ok(!f.calls.includes('body') && !f.calls.includes('enqueue'));
});

test('a scan with a card or a card sheet is never sent', async () => {
  for (const kind of ['card', 'sheet'] as const) {
    const f = fake({ pages: [page('a'), page('b', { kind })] });
    assert.deepEqual(await makeScanSearchable(f.deps), { kind: 'card' });
    assert.deepEqual(f.sent, []);
    assert.ok(!f.calls.includes('hub'));
  }
  assert.equal(isCardScan([page('a')]), false);
});

test('without AI hub ready nothing is sent and the screen gets the hub state', async () => {
  for (const state of ['missing', 'not-allowed', 'no-key', 'version'] as const) {
    const f = fake({ state });
    assert.deepEqual(await makeScanSearchable(f.deps), { kind: 'hub', state, read: 0 });
    assert.deepEqual(f.sent, []);
  }
});

test('only pages not read yet are sent; consent is asked only before the first page of a scan is read', async () => {
  const pages = [page('a', { ocrState: 'done' }), page('b')];
  assert.equal(needsConsent(pages), false);
  assert.equal(needsConsent([page('a'), page('b', { ocrState: 'failed' })]), true);
  const f = fake({ pages });
  assert.deepEqual(await makeScanSearchable(f.deps), { kind: 'done', read: 1 });
  assert.deepEqual(f.sent, ['file:///s/pages/b.jpg']);
});

test('a hub that stops answering keeps the pages already read, indexes them and says it is waiting', async () => {
  let n = 0;
  const f = fake({
    pages: [page('a'), page('b'), page('c')],
    read: async () => {
      if (++n === 2) throw new AiError('unanswered', 'Waiting for AI hub to answer');
      return 'one';
    },
  });
  assert.deepEqual(await makeScanSearchable(f.deps), { kind: 'waiting', read: 1 });
  assert.equal(f.body(), 'one');
  assert.deepEqual(f.calls.slice(-2), ['body', 'enqueue']);
});

test('a hub that needs the owner mid-run gives its state; a too-large page and other faults give a plain line', async () => {
  let state: HubState = 'ready';
  const f = fake({
    read: async () => {
      state = 'no-key';
      throw new AiError('auth', 'Add a key in AI hub');
    },
  });
  f.deps.hubState = async () => state;
  assert.deepEqual(await makeScanSearchable(f.deps), { kind: 'hub', state: 'no-key', read: 0 });
  assert.ok(!f.calls.includes('enqueue'));

  const big = fake({ read: async () => Promise.reject(new AiError('bad_request', 'That photo is too large to read. Use a smaller one.')) });
  const r = await makeScanSearchable(big.deps);
  assert.deepEqual(r, { kind: 'failed', line: 'That photo is too large to read. Use a smaller one.', read: 0 });

  const long = fake({ read: async () => Promise.reject(new AiError('too_long', 'Too big.')) });
  assert.deepEqual(await makeScanSearchable(long.deps), { kind: 'failed', line: 'Too big.', read: 0 });

  const odd = await makeScanSearchable(fake({ read: async () => Promise.reject(new Error('boom')) }).deps);
  assert.equal(odd.kind === 'failed' && /couldn't read the pages/.test(odd.line), true);
});

test('a missing page picture stops the run with a plain line', async () => {
  const f = fake({ missing: ['b'] });
  const r = await makeScanSearchable(f.deps);
  assert.deepEqual(r, { kind: 'failed', line: 'A page picture is missing from this phone.', read: 1 });
  assert.match(scanTextLine(r as Extract<typeof r, { kind: 'failed' }>, 2), /Read 1 of the pages/);
  assert.deepEqual(f.calls.slice(-2), ['body', 'enqueue']);
});

test('the done line counts the pages read', () => {
  assert.match(scanTextLine({ kind: 'done', read: 3 }, 3), /^Read 3 pages of 3\./);
  assert.match(scanTextLine({ kind: 'done', read: 1 }, 2), /^Read 1 page of 2\./);
  assert.equal(scanTextLine({ kind: 'done', read: 0 }, 2), 'Ask can already read every page.');
});
