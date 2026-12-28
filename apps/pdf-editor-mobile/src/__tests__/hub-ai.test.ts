import assert from 'node:assert/strict';
import { test } from 'node:test';

import { AiError, BOUNDED_PAUSE, EMBED_DIMS, IMAGE_PROMPT, PAUSING } from '@apps-hub/knowledge-core';
import { AiHubError, ERROR_KINDS, type ErrorKind } from 'ai-hub-client/src/contract.ts';

import { HUB_MAX_IMAGE, HUB_MAX_TOKENS, hubAi, jsonPart, toAiError, type Hub } from '../nexus/hub-ai.ts';
import type { HubState } from '../nexus/hub-state.ts';

const usage = { inputTokens: 0, cachedTokens: 0, outputTokens: 0 };
const reply = (text: string) => ({ text, toolCalls: [], usage, model: 'm' });

function vector(dims: number, value = 3): Float32Array {
  return new Float32Array(dims).fill(value);
}

type Overrides = { [K in keyof Hub]?: (req: Parameters<Hub[K]>[0]) => unknown };

function fakeHub(over: Overrides = {}) {
  const requests: { job: string; req: unknown }[] = [];
  const hub: Hub = {
    chat: async (req) => (requests.push({ job: 'chat', req }), reply('hub text')),
    vision: async (req) => (requests.push({ job: 'vision', req }), reply('hub image')),
    embed: async (req) => (requests.push({ job: 'embed', req }), { vectors: req.texts.map(() => vector(EMBED_DIMS)), dims: EMBED_DIMS, model: 'gemini-embedding-001' }),
    transcribe: async (req) => (requests.push({ job: 'transcribe', req }), { text: 'hi there', segments: [{ start: 0.5, end: 1.5, text: ' hi ' }] }),
  };
  for (const [k, v] of Object.entries(over)) Object.assign(hub, { [k]: async (req: unknown) => (requests.push({ job: k, req }), (v as (r: unknown) => unknown)(req)) });
  return { hub, requests };
}

function setup(over: Overrides = {}) {
  const fake = fakeHub(over);
  const states: HubState[] = [];
  const ai = hubAi({ hub: fake.hub, onState: (s) => states.push(s) });
  return { ai, requests: fake.requests, states };
}

const fail = (kind: ErrorKind) => () => {
  throw new AiHubError(kind, `hub said ${kind}`);
};

const auth = (message: string) => (e: unknown) => e instanceof AiError && e.kind === 'auth' && e.message === message;

test('a hub that is missing, not allowed, out of keys or too old becomes the one thing the owner does, and the queue pauses', async () => {
  const cases: [ErrorKind, HubState, string][] = [
    ['hub-missing', 'missing', 'AI needs AI hub'],
    ['not-allowed', 'not-allowed', 'Allow Nexus in AI hub'],
    ['no-key', 'no-key', 'Add a key in AI hub'],
    ['version', 'version', 'Update AI hub'],
  ];
  for (const [kind, state, line] of cases) {
    const s = setup({ chat: fail(kind) });
    await assert.rejects(s.ai.answer('q', ['a']), auth(line));
    assert.deepEqual(s.states, [state]);
    assert.equal(s.requests.length, 1, 'one hub call, no second try and no other service');
  }
});

test('a native rejection that carries a code is read like an AiHubError', async () => {
  const s = setup({
    chat: () => {
      throw Object.assign(new Error('Caused by: not installed'), { code: 'hub-missing' });
    },
  });
  await assert.rejects(s.ai.complete('sys', 'user', false), auth('AI needs AI hub'));
});

test('no hub wording or error kind reaches the owner', () => {
  for (const kind of ERROR_KINDS) {
    const err = toAiError(new AiHubError(kind, 'RAW hub text, stack at com.haroon.aihub.Foo'));
    assert.doesNotMatch(err.message, /RAW|com\.haroon|stack|provider-error|no-key|not-allowed|hub-missing|Groq|Gemini/, kind);
    assert.ok(err.message.length > 0 && /^[A-Z]/.test(err.message), kind);
  }
});

test('errors the owner cannot fix map to what the queue understands', async () => {
  const cases: [ErrorKind, AiError['kind']][] = [
    ['busy', 'rate'],
    ['timeout', 'timeout'],
    ['dropped', 'dropped'],
    ['provider-error', 'unanswered'],
    ['too-large', 'too_long'],
    ['invalid', 'bad_request'],
  ];
  for (const [hubKind, aiKind] of cases) {
    const s = setup({ chat: fail(hubKind) });
    await assert.rejects(s.ai.answer('q', ['a']), (e: unknown) => e instanceof AiError && e.kind === aiKind);
    assert.deepEqual(s.states, [], 'a problem the owner cannot fix leaves the hub state alone');
  }
});

test('a hub service that did not answer pauses the queue (bounded); a timeout is billed and counts, like a real bad request', () => {
  const err = toAiError(new AiHubError('provider-error', 'AI hub couldn\'t reach Groq. Check the phone\'s connection and try again.'));
  assert.ok(PAUSING.includes(err.kind) && BOUNDED_PAUSE.includes(err.kind), 'provider-error pauses, bounded');
  assert.equal(err.message, 'Waiting for AI hub to answer');
  for (const kind of ['timeout', 'dropped', 'too-large', 'invalid', 'cancelled'] as const) assert.ok(!PAUSING.includes(toAiError(new AiHubError(kind, 'x')).kind), `${kind} counts`);
  assert.ok(!PAUSING.includes(new AiError('bad_reply', 'x').kind));
});

test('a failed call on a phone with no connection says so, and the item waits without a limit', async () => {
  const lost = new AiHubError('provider-error', "AI hub couldn't reach Groq.");
  const err = toAiError(lost, undefined, () => true);
  assert.deepEqual([err.kind, err.message], ['offline', 'Waiting for a connection']);
  assert.ok(PAUSING.includes(err.kind) && !BOUNDED_PAUSE.includes(err.kind), 'being offline never uses up a try');
  assert.equal(toAiError(lost, undefined, () => false).message, 'Waiting for AI hub to answer');
  // Only the hub's own "no answer" is about the connection; what the owner has to do in AI hub stays the message.
  assert.equal(toAiError(new AiHubError('no-key', 'x'), undefined, () => true).message, 'Add a key in AI hub');
  assert.equal(toAiError(new AiHubError('timeout', 'x'), undefined, () => true).kind, 'timeout');

  const ai = hubAi({ hub: fakeHub({ chat: fail('provider-error') }).hub, offline: () => true });
  await assert.rejects(ai.answer('q', ['a']), (e: unknown) => e instanceof AiError && e.kind === 'offline');
});

test('a text the service refuses for its size is called too long, not a connection problem', () => {
  const err = toAiError(new AiHubError('provider-error', 'Groq rejected the request (HTTP 413): {"error":{"message":"Request too large for model"}}'));
  assert.equal(err.kind, 'too_long');
  assert.match(err.message, /too long/);
  assert.equal(toAiError(new AiHubError('provider-error', 'Groq rejected the request (HTTP 400): it said "HTTP 413"')).kind, 'unanswered');
  // A newer AI hub has a kind for it, with the same words; the client's own limits use that kind too, for texts and files alike.
  for (const said of ['Groq rejected the request (HTTP 413): {}', 'Groq rejected the request (HTTP 400): {"code":"context_length_exceeded"}', 'The request is over 512 KB. Send images and audio as the attachment.', 'This audio is over 25 MB. Send a smaller one.']) {
    const e = toAiError(new AiHubError('too-large', said));
    assert.deepEqual([e.kind, e.message], ['too_long', err.message], said);
  }
  assert.match(err.message, /too big/, 'it can also be a photo or a recording');
});

test('a call that works says AI hub is ready', async () => {
  const s = setup();
  assert.equal(await s.ai.answer('q', ['a']), 'hub text');
  assert.deepEqual(s.states, ['ready']);
});

test('embed asks for 512 dimensions and returns unit vectors', async () => {
  const s = setup();
  const [v] = await s.ai.embed(['a']);
  assert.deepEqual(s.requests[0], { job: 'embed', req: { texts: ['a'], dimensions: EMBED_DIMS } });
  assert.equal(v.length, EMBED_DIMS);
  assert.ok(Math.abs(Math.hypot(...v) - 1) < 1e-5);
});

test('embed with another vector size or model pauses and tells the owner to set Embeddings in AI hub', async () => {
  for (const other of [
    { dims: 768, model: 'gemini-embedding-001' },
    { dims: EMBED_DIMS, model: 'text-embedding-004' },
  ]) {
    const s = setup({ embed: (req) => ({ vectors: (req as { texts: string[] }).texts.map(() => vector(other.dims)), ...other }) });
    await assert.rejects(s.ai.embed(['a', 'b']), (e: unknown) => e instanceof AiError && e.kind === 'auth' && /set Embeddings to gemini-embedding-001/.test(e.message));
  }
});

test('the wrong number of vectors is a hub fault that counts attempts instead of waiting for the owner', async () => {
  const s = setup({ embed: () => ({ vectors: [vector(EMBED_DIMS)], dims: EMBED_DIMS, model: 'gemini-embedding-001' }) });
  await assert.rejects(s.ai.embed(['a', 'b']), (e: unknown) => e instanceof AiError && e.kind === 'bad_reply' && !PAUSING.includes(e.kind));
});

test('transcribe asks for segments and returns them with their times', async () => {
  const s = setup();
  const out = await s.ai.transcribe({ uri: 'file:///x/audio.m4a', name: 'audio.m4a', type: 'audio/mp4' });
  assert.deepEqual(s.requests[0].req, { file: 'file:///x/audio.m4a', fileName: 'audio.m4a', mime: 'audio/mp4', segments: true });
  assert.deepEqual(out, [{ text: 'hi', locator: { startSec: 0.5, endSec: 1.5 } }]);
});

test('transcribe carries the language the owner picked, and none for Auto', async () => {
  const s = setup();
  await s.ai.transcribe({ uri: 'file:///x/audio.m4a', name: 'audio.m4a', type: 'audio/mp4', language: 'ur' });
  assert.deepEqual(s.requests[0].req, { file: 'file:///x/audio.m4a', fileName: 'audio.m4a', mime: 'audio/mp4', segments: true, language: 'ur' });
  await s.ai.transcribe({ uri: 'file:///x/audio.m4a', name: 'audio.m4a', type: 'audio/mp4' });
  assert.equal('language' in (s.requests[1].req as object), false);
});

test('a hub too old for a language says to update it, and nothing waits on a guess', async () => {
  const s = setup({ transcribe: fail('version') });
  await assert.rejects(s.ai.transcribe({ uri: 'file:///a.m4a', name: 'audio.m4a', type: 'audio/mp4', language: 'ar' }), auth('Update AI hub'));
});

test('transcribe on a hub too old for segments says to update it', async () => {
  const s = setup({ transcribe: fail('version') });
  await assert.rejects(s.ai.transcribe({ uri: 'file:///a.m4a', name: 'audio.m4a', type: 'audio/mp4' }), auth('Update AI hub'));
});

test('readImage sends the file to the hub, and a photo over the hub limit is refused before anything is sent', async () => {
  const file = (size: number) => ({ uri: 'file:///i/image.jpg', size });
  const s = setup();
  assert.equal(await s.ai.readImage(file(1000)), 'hub image');
  assert.deepEqual(s.requests[0].req, { messages: [{ role: 'user', content: IMAGE_PROMPT }], image: 'file:///i/image.jpg', mime: 'image/jpeg', maxTokens: HUB_MAX_TOKENS });
  await assert.rejects(s.ai.readImage(file(HUB_MAX_IMAGE + 1)), (e: unknown) => e instanceof AiError && e.kind === 'bad_request' && /too large/.test(e.message));
  assert.equal(s.requests.length, 1);
});

test('readImage sends a fixed prompt of Nexus when one is given, with the same size limit', async () => {
  const s = setup();
  await s.ai.readImage({ uri: 'file:///s/pages/p.jpg', size: 10 }, 'Copy the text.');
  assert.deepEqual(s.requests[0].req, { messages: [{ role: 'user', content: 'Copy the text.' }], image: 'file:///s/pages/p.jpg', mime: 'image/jpeg', maxTokens: HUB_MAX_TOKENS });
  await assert.rejects(s.ai.readImage({ uri: 'file:///big.jpg', size: HUB_MAX_IMAGE + 1 }, 'Copy the text.'), (e: unknown) => e instanceof AiError && e.kind === 'bad_request');
  assert.equal(s.requests.length, 1);
});

test('extract reads a fenced JSON reply, runs in the background and asks for the full token budget', async () => {
  const s = setup({ chat: () => reply('```json\n{"concepts":[]}\n```') });
  assert.deepEqual(await s.ai.extract(['seg']), { concepts: [] });
  const req = s.requests[0].req as { priority: string; maxTokens: number; messages: { role: string }[] };
  assert.equal(req.priority, 'background');
  assert.equal(req.maxTokens, HUB_MAX_TOKENS);
  assert.deepEqual(req.messages.map((m) => m.role), ['system', 'user']);
});

test('an unreadable graph from the hub is a bad_reply', async () => {
  const s = setup({ chat: () => reply('no json here') });
  await assert.rejects(s.ai.extract(['seg']), (e: unknown) => e instanceof AiError && e.kind === 'bad_reply');
});

test('jsonPart keeps the object and leaves other text alone', () => {
  assert.equal(jsonPart('Here: {"a":{"b":1}} done'), '{"a":{"b":1}}');
  assert.equal(jsonPart('plain'), 'plain');
});

test('Ask and the graph fence their data with the code the app gives, fresh for every call', async () => {
  let n = 0;
  const fake = fakeHub();
  const ai = hubAi({ hub: fake.hub, nonce: () => (++n).toString(16).padStart(16, '0') });
  await ai.answer('why?', ['a'], {});
  await ai.answer('why?', ['a'], {});
  await ai.extract(['a']).catch(() => {});
  const users = fake.requests.map((r) => (r.req as { messages: { role: string; content: string }[] }).messages.find((m) => m.role === 'user')!.content);
  assert.deepEqual(users.map((u) => u.split('\n')[0]), ['<<<SOURCES 0000000000000001>>>', '<<<SOURCES 0000000000000002>>>', '<<<DOCUMENT 0000000000000003>>>']);
  assert.equal(ai.nonce?.(), '0000000000000004', 'minutes and receipts get the same source');
});

test("the fence code comes from the phone's SecureRandom when nexus-links is there, and crypto only where it is not", async () => {
  const { platformNonce } = await import('../nexus/nonce.ts');
  let asked = 0;
  const phone = { randomHex: (b: number) => (asked++, 'cd'.repeat(b)) };
  const saved = globalThis.crypto;
  try {
    // A global getRandomValues is ignored on Android: it could be a Math.random polyfill.
    Object.defineProperty(globalThis, 'crypto', { value: { getRandomValues: (a: Uint8Array) => a.fill(7) }, configurable: true });
    assert.equal(platformNonce(phone)(), 'cd'.repeat(16));
    assert.equal(asked, 1);
    for (const bad of [{ randomHex: () => 'not hex' }, { randomHex: () => 'CD'.repeat(16) }, { randomHex: (): string => { throw new Error('gone'); } }]) {
      assert.throws(() => platformNonce(bad)(), (e: unknown) => e instanceof AiError && e.kind === 'bad_request', 'a failing native module never falls back');
    }
    // No native module (iOS, tests): the global crypto.
    assert.equal(platformNonce(null)(), '07'.repeat(16));
    assert.equal(platformNonce({})(), '07'.repeat(16));
    Object.defineProperty(globalThis, 'crypto', { value: undefined, configurable: true });
    assert.throws(() => platformNonce(null)(), (e: unknown) => e instanceof AiError && e.kind === 'bad_request');
    const { ai, requests } = setup();
    await assert.rejects(ai.answer('why?', ['a'], {}));
    assert.equal(requests.length, 0, 'no prompt goes out without a code');
  } finally {
    Object.defineProperty(globalThis, 'crypto', { value: saved, configurable: true });
  }
});

test('no safe fence code is a bad request the owner reads at once, never a wait for AI hub', async () => {
  const fake = fakeHub();
  const ai = hubAi({ hub: fake.hub, nonce: () => 'not a code' });
  const unsafe = (e: unknown) => e instanceof AiError && e.kind === 'bad_request' && e.message === 'Nexus could not make a safe request on this phone.';
  await assert.rejects(ai.answer('why?', ['a'], {}), unsafe);
  await assert.rejects(ai.extract(['a']), unsafe);
  assert.equal(fake.requests.length, 0);
  assert.ok(!PAUSING.includes('bad_request'), 'the queue does not pause on it');
});
