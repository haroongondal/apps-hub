// The AI hub client against a fake hub, as a state machine: random chat, vision, embed and transcribe requests with random
// features, hubs of version 1 to 3 that answer, refuse, time out, go away or change their embedding model between batches.
// After every call: each request asks for the lowest apiVersion that carries everything it set and drops nothing; a hub too
// old for it gets nothing and the call fails as `version`; every failure is a typed AiHubError and only hub-missing,
// not-allowed, version and no-key allow the app's own key; embeddings come back in order, one per text, from one model;
// nothing the owner typed or the hub replied is logged. fixtures/request-vectors.json (checked here and by the Kotlin
// HubLimitsVectorsTest) pins what the builders send, so the native side's own checks are run on the same requests.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { register } from 'node:module';
import { mock, test } from 'node:test';

type Native = {
  hubVersion(): Promise<number>;
  submit(json: string, file: string | null): Promise<string>;
  cancel(id: string): Promise<void>;
};
const fake: { impl: Native } = {
  impl: { hubVersion: async () => 1, submit: async () => '{}', cancel: async () => {} },
};
// index.ts takes its native half from expo-modules-core, which Node cannot load (TypeScript under node_modules), so a
// loader hook hands it a stand-in that forwards to `fake`.
(globalThis as { aiHubFake?: unknown }).aiHubFake = {
  hubVersion: () => fake.impl.hubVersion(),
  submit: (j: string, f: string | null) => fake.impl.submit(j, f),
  cancel: (id: string) => fake.impl.cancel(id),
};
const stand = 'data:text/javascript,export const requireNativeModule = () => globalThis.aiHubFake;';
register(
  `data:text/javascript,${encodeURIComponent(
    `export async function resolve(s, c, next) { return s === 'expo-modules-core' ? { url: ${JSON.stringify(stand)}, shortCircuit: true } : next(s, c); }`,
  )}`,
);
const { aiHub, AiHubError, canFallBack, chatJson, embedJsons, transcribeJson, MAX_TEXTS } = await import('../index.ts');
import type { ChatRequest, EmbedRequest, TranscribeRequest } from '../contract.ts';

function rng(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { next, int: (n: number) => Math.floor(next() * n), pick: <T>(xs: readonly T[]) => xs[Math.floor(next() * xs.length)], chance: (p: number) => next() < p };
}
type R = ReturnType<typeof rng>;

const HUB_KINDS = ['hub-missing', 'not-allowed', 'version', 'no-key', 'too-large', 'invalid', 'busy', 'cancelled', 'timeout', 'dropped', 'provider-error'];
const secret = (r: R) => `SECRET-${r.int(1e9)}`;

function chatReq(r: R, words: string[]): ChatRequest {
  const text = secret(r);
  words.push(text);
  const req: ChatRequest = { messages: [{ role: 'user', content: r.chance(0.2) ? [{ type: 'image_url', image_url: { url: 'data:image/png;base64,AA' } }, { type: 'text', text }] : text }] };
  if (r.chance(0.3)) req.toolChoice = r.pick(['auto', 'required', 'none'] as const);
  if (r.chance(0.2)) req.reasoningEffort = r.pick(['low', 'medium', 'high'] as const);
  if (r.chance(0.2)) req.service = r.pick(['groq', 'gemini'] as const);
  if (r.chance(0.1)) req.wantRaw = true;
  if (r.chance(0.3)) req.maxTokens = 1 + r.int(4000);
  if (r.chance(0.3)) req.priority = 'background';
  return req;
}
const needsForChat = (req: ChatRequest) =>
  req.toolChoice !== undefined || req.reasoningEffort !== undefined || req.service !== undefined || req.wantRaw === true ||
  req.messages.some((m) => Array.isArray(m.content)) ? 3 : 1;

async function run(seed: number) {
  const r = rng(seed);
  const words: string[] = [];
  const logged: string[] = [];
  const spies = (['log', 'warn', 'error', 'info', 'debug'] as const).map((k) => mock.method(console, k, (...a: unknown[]) => void logged.push(a.map(String).join(' '))));
  const hubVersion = r.pick([1, 2, 3]);
  let hubGone = r.chance(0.1);
  let embedModel = 'gemini-embedding-001';
  const sent: Record<string, unknown>[] = [];
  const models: string[] = [];
  // Checked after each call: a throw inside the fake would only come back as a typed hub failure.
  const problems: string[] = [];
  fake.impl = {
    hubVersion: async () => {
      if (hubGone) throw Object.assign(new Error('gone'), { code: 'hub-missing' });
      return hubVersion;
    },
    // The native side as AiHubClient.kt does it: the hub's version is asked first, and an older hub is sent nothing.
    submit: async (json, file) => {
      if (hubGone) throw Object.assign(new Error("→ Caused by: AI hub isn't installed."), { code: 'hub-missing' });
      const o = JSON.parse(json) as Record<string, unknown>;
      if (hubVersion < (o.apiVersion as number)) throw Object.assign(new Error('This needs a newer AI hub.'), { code: 'version' });
      sent.push(o);
      if (r.chance(0.12)) throw Object.assign(new Error('refused'), { code: r.pick([...HUB_KINDS, 'ERR_UNKNOWN']) });
      if (r.chance(0.03)) hubGone = true;
      if (o.job === 'embed') {
        if (r.chance(0.15)) embedModel = r.pick(['gemini-embedding-001', 'text-embedding-004']);
        models.push(embedModel);
        const dims = (o.dimensions as number | undefined) ?? 4;
        const vecs = (o.texts as string[]).map((t) => {
          const v = new Float32Array(dims);
          v[0] = Number(t.slice(1));
          return Buffer.from(new Uint8Array(v.buffer)).toString('base64');
        });
        return JSON.stringify({ vectorsB64: vecs, dims, model: embedModel });
      }
      if (o.job === 'transcribe') {
        if (!file) problems.push('a transcription was sent without its file');
        const text = secret(r);
        words.push(text);
        return JSON.stringify({ text, segments: o.segments ? [{ start: 0, end: 1, text }] : undefined });
      }
      if (o.job === 'vision' && !file) problems.push('a picture question was sent without its picture');
      if ((o.job === 'chat' || o.job === 'embed') && file) problems.push(`a ${String(o.job)} request was sent with an attachment`);
      const text = secret(r);
      words.push(text);
      return JSON.stringify({ text, toolCalls: [], usage: {}, model: 'm', ...(o.apiVersion === 3 ? { raw: { role: 'assistant', content: text }, service: 'gemini' } : {}) });
    },
    cancel: async () => {},
  };
  const fail = (m: string): never => assert.fail(`seed ${seed}: ${m}`);
  for (let step = 0; step < 25; step++) {
    const before = sent.length;
    const modelsBefore = models.length;
    const op = r.int(5);
    let need = 1;
    let call: () => Promise<unknown>;
    let texts: string[] = [];
    if (op <= 1) {
      const req = chatReq(r, words);
      need = needsForChat(req);
      call = op === 0 ? () => aiHub.chat(req) : () => aiHub.vision({ ...req, image: '/data/p.jpg', mime: 'image/jpeg' });
    } else if (op === 2) {
      texts = Array.from({ length: 1 + r.int(20) }, (_, i) => `t${i}`);
      const req: EmbedRequest = { texts, ...(r.chance(0.6) ? { dimensions: 512 } : {}) };
      need = req.dimensions !== undefined ? 2 : 1;
      call = () => aiHub.embed(req);
    } else if (op === 3) {
      const req: TranscribeRequest = { file: '/data/a.m4a', fileName: 'a.m4a', mime: 'audio/mp4', ...(r.chance(0.5) ? { segments: true } : {}), ...(r.chance(0.3) ? { language: r.pick(['en', 'ur', 'ar'] as const) } : {}) };
      need = req.language !== undefined ? 3 : req.segments ? 2 : 1;
      call = () => aiHub.transcribe(req);
    } else {
      const want = 1 + r.int(3);
      const a = await aiHub.available(want);
      if (hubGone ? a.ok || a.kind !== 'hub-missing' : a.ok !== hubVersion >= want) fail(`available(${want}) on a version ${hubVersion} hub: ${JSON.stringify(a)}`);
      if (!a.ok && !hubGone && a.kind !== 'version') fail(`an old hub reads as ${a.kind}`);
      continue;
    }
    let out: unknown;
    let err: unknown = null;
    try {
      out = await call();
    } catch (e) {
      err = e;
    }
    // Every request names exactly the lowest version that carries what it set: a newer hub is not asked for when it is
    // not needed (so an older hub still serves it), and a feature is never sent to a hub too old to read it.
    if (problems.length) fail(problems.join('; '));
    for (const o of sent.slice(before)) if (o.apiVersion !== need) fail(`${String(o.job)} sent as version ${String(o.apiVersion)}, needs ${need}`);
    if (op === 2 && sent.slice(before).some((o) => (o.texts as string[]).length > MAX_TEXTS)) fail('an embed batch over the limit');
    if (err === null) {
      if (hubVersion < need) fail(`a version ${hubVersion} hub served a request that needs ${need}`);
      if (op === 2) {
        const reply = out as { vectors: Float32Array[]; model: string };
        if (reply.vectors.length !== texts.length) fail(`${reply.vectors.length} vectors for ${texts.length} texts`);
        reply.vectors.forEach((v, i) => v[0] !== i && fail(`vector ${i} out of order`));
        const used = new Set(models.slice(modelsBefore));
        if (used.size !== 1 || !used.has(reply.model)) fail(`one embed reply from models ${[...used].join(', ')} reads as ${reply.model}`);
      }
    } else {
      if (!(err instanceof AiHubError)) fail(`untyped failure ${String(err)}`);
      const kind = (err as InstanceType<typeof AiHubError>).kind;
      if (!HUB_KINDS.includes(kind)) fail(`unknown kind ${kind}`);
      if (!hubGone && hubVersion < need && kind !== 'version') fail(`an old hub failed as ${kind}, not version`);
      if (hubVersion < need && sent.length !== before) fail('an old hub was sent the request');
      if (canFallBack(kind) !== ['hub-missing', 'not-allowed', 'version', 'no-key'].includes(kind)) fail(`fallback rule for ${kind}`);
      if (words.some((w) => (err as Error).message.includes(w))) fail('a prompt or reply is in an error message');
    }
  }
  for (const s of spies) s.mock.restore();
  if (logged.some((l) => words.some((w) => l.includes(w)))) assert.fail(`seed ${seed}: a prompt or reply was logged`);
}

test('client state machine: versions, refusals, fallbacks, embed batches and logs against random hubs', async () => {
  for (let seed = 1; seed <= 300; seed++) await run(seed);
});

test('embeddings from one request never mix two models: a hub that switched model between batches is an error', async () => {
  let n = 0;
  fake.impl = {
    hubVersion: async () => 2,
    submit: async (json) => {
      const o = JSON.parse(json) as { texts: string[] };
      const model = n++ === 0 ? 'gemini-embedding-001' : 'text-embedding-004';
      return JSON.stringify({ vectorsB64: o.texts.map(() => Buffer.from(new Uint8Array(8)).toString('base64')), dims: 2, model });
    },
    cancel: async () => {},
  };
  await assert.rejects(aiHub.embed({ texts: Array.from({ length: MAX_TEXTS + 1 }, (_, i) => `t${i}`), dimensions: 2 }), (e: unknown) => e instanceof AiHubError && e.kind === 'provider-error');
});

// Shared with the Kotlin HubLimitsVectorsTest: what the builders send, and the lowest hub version each one needs.
const vectorsFile = new URL('../../fixtures/request-vectors.json', import.meta.url);
function vectors() {
  const r = rng(2121);
  const out: { json: string; attachment: number | null; requestId: string; apiVersion: number; job: string }[] = [];
  for (let i = 0; i < 300; i++) {
    const id = `v${i}`;
    const op = r.int(4);
    let json: string;
    let need: number;
    if (op <= 1) {
      const req = chatReq(r, []);
      need = needsForChat(req);
      json = chatJson(op === 0 ? 'chat' : 'vision', { ...req, mime: 'image/jpeg' }, id);
    } else if (op === 2) {
      const dims = r.chance(0.5);
      need = dims ? 2 : 1;
      json = embedJsons({ texts: Array.from({ length: 1 + r.int(MAX_TEXTS) }, (_, k) => `t${k}`), ...(dims ? { dimensions: 512 } : {}) }, () => id)[0];
    } else {
      const req: TranscribeRequest = { file: 'f', fileName: 'a.m4a', mime: 'audio/mp4', ...(r.chance(0.5) ? { segments: true } : {}), ...(r.chance(0.3) ? { language: r.pick(['en', 'ur', 'ar'] as const) } : {}) };
      need = req.language !== undefined ? 3 : req.segments ? 2 : 1;
      json = transcribeJson(req, id);
    }
    out.push({ json, attachment: op === 1 || op === 3 ? 1000 : null, requestId: id, apiVersion: need, job: (JSON.parse(json) as { job: string }).job });
  }
  return out;
}

test('request vectors: the builders send what the shared file says, at the lowest version that carries each request', () => {
  const now = vectors();
  if (process.env.WRITE_REQUEST_VECTORS === '1') writeFileSync(vectorsFile, `${JSON.stringify({ requests: now }, null, 1)}\n`);
  assert.deepEqual(JSON.parse(readFileSync(vectorsFile, 'utf8')).requests, now);
  for (const v of now) assert.equal((JSON.parse(v.json) as { apiVersion: number }).apiVersion, v.apiVersion, v.json);
});
