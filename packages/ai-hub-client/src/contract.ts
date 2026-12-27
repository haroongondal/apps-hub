// The hub's JSON contract with no native import; fixtures/contract.json pins it to the hub's JVM tests.

export const API_VERSION = 3;
export const MAX_TEXTS = 8;

export type ErrorKind =
  | 'hub-missing'
  | 'not-allowed'
  | 'version'
  | 'no-key'
  | 'too-large'
  | 'invalid'
  | 'busy'
  | 'cancelled'
  | 'timeout'
  | 'dropped'
  | 'provider-error';

export const ERROR_KINDS: readonly ErrorKind[] = [
  'hub-missing',
  'not-allowed',
  'version',
  'no-key',
  'too-large',
  'invalid',
  'busy',
  'cancelled',
  'timeout',
  'dropped',
  'provider-error',
];

export function canFallBack(kind: ErrorKind): boolean {
  return kind === 'hub-missing' || kind === 'not-allowed' || kind === 'version' || kind === 'no-key';
}

export class AiHubError extends Error {
  kind: ErrorKind;
  constructor(kind: ErrorKind, message: string) {
    super(message);
    this.name = 'AiHubError';
    this.kind = kind;
  }
}

export function errorFrom(e: unknown): AiHubError {
  if (e instanceof AiHubError) return e;
  const code = (e as { code?: unknown } | null)?.code;
  const kind = ERROR_KINDS.find((k) => k === code) ?? 'provider-error';
  const text = e instanceof Error ? e.message : String(e);
  const message = (text.split('Caused by: ').pop() ?? text).trim() || 'AI hub hit an unexpected error. Try again.';
  return new AiHubError(kind, message);
}

export type Priority = 'foreground' | 'background';
export type Role = 'system' | 'user' | 'assistant' | 'tool';

export interface ChatMessage {
  role: Role;
  content?: string | Array<Record<string, unknown>> | null;
  tool_call_id?: string;
  tool_calls?: unknown[];
  [key: string]: unknown;
}

export interface ToolSpec {
  name: string;
  description?: string;
  parameters: Record<string, unknown>;
}

interface Common {
  priority?: Priority;
  requestId?: string;
}

export type ToolChoice = 'auto' | 'required' | 'none';
export type Effort = 'low' | 'medium' | 'high';
export type Service = 'groq' | 'gemini';

export interface ChatRequest extends Common {
  messages: ChatMessage[];
  tools?: ToolSpec[];
  maxTokens?: number;
  // apiVersion 3. Any of these (or a picture in a message, or wantRaw) sends the request as version 3; a hub that is older fails it with `version`.
  toolChoice?: ToolChoice;
  reasoningEffort?: Effort; // Groq only; Gemini ignores it
  service?: Service; // pin the service: a run that replays Gemini's thought signatures stays on 'gemini'
  wantRaw?: boolean; // ask for `raw` in the reply without using anything else from version 3
}

export interface VisionRequest extends ChatRequest {
  image: string;
  mime: string;
}

export interface EmbedRequest {
  priority?: Priority;
  texts: string[];
  dimensions?: number;
}

/** Whisper's codes for the languages the owner's apps offer. Left out, the service detects the language itself. */
export type TranscribeLanguage = 'en' | 'ur' | 'ar';
export const TRANSCRIBE_LANGUAGES: readonly TranscribeLanguage[] = ['en', 'ur', 'ar'];

export interface TranscribeRequest extends Common {
  file: string;
  fileName: string;
  mime: string;
  segments?: boolean;
  // apiVersion 3. A request with a language goes out as version 3, so a hub too old to use it fails with `version` instead of quietly guessing the language.
  language?: TranscribeLanguage;
}

export interface ToolCall {
  id: string;
  name: string;
  args: Record<string, unknown>;
}

export interface ChatReply {
  text: string | null;
  toolCalls: ToolCall[];
  usage: { inputTokens: number; cachedTokens: number; outputTokens: number };
  model: string;
  // apiVersion 3 replies only. `raw` is the assistant message as the service sent it (role, content, tool_calls, reasoning_details): put it back into the next request's messages unchanged, since Gemini's thought signatures ride inside it.
  raw?: ChatMessage;
  service?: Service;
}

export interface EmbedReply {
  vectors: Float32Array[];
  dims: number;
  model: string;
}

export interface Segment {
  start: number;
  end: number;
  text: string;
}

export interface TranscribeReply {
  text: string;
  segments?: Segment[];
}

const ID = /^[A-Za-z0-9_-]{1,64}$/;

export function newRequestId(): string {
  return `r${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
}

function idOf(requestId: string | undefined): string {
  const id = requestId ?? newRequestId();
  if (!ID.test(id)) throw new AiHubError('invalid', 'The requestId must be 1 to 64 letters, digits, - or _.');
  return id;
}

const hasPicture = (m: ChatMessage): boolean =>
  Array.isArray(m.content) && m.content.some((p) => isObject(p) && p.type === 'image_url');

// A request that uses nothing newer goes out as apiVersion 1, so a hub that is not updated yet still serves it.
export function chatJson(job: 'chat' | 'vision', req: ChatRequest & { mime?: string }, requestId?: string): string {
  const v3 = req.toolChoice !== undefined || req.reasoningEffort !== undefined || req.service !== undefined || req.wantRaw === true || req.messages.some(hasPicture);
  return JSON.stringify({
    apiVersion: v3 ? 3 : 1,
    requestId: idOf(requestId ?? req.requestId),
    job,
    priority: req.priority ?? 'foreground',
    messages: req.messages,
    ...(req.tools ? { tools: req.tools } : {}),
    ...(req.maxTokens !== undefined ? { maxTokens: req.maxTokens } : {}),
    ...(req.toolChoice !== undefined ? { toolChoice: req.toolChoice } : {}),
    ...(req.reasoningEffort !== undefined ? { reasoningEffort: req.reasoningEffort } : {}),
    ...(req.service !== undefined ? { service: req.service } : {}),
    ...(job === 'vision' ? { mime: req.mime } : {}),
  });
}

export function embedJsons(req: EmbedRequest, ids: () => string = newRequestId): string[] {
  if (req.texts.length === 0) throw new AiHubError('invalid', 'Give at least one text to embed.');
  const out: string[] = [];
  for (let i = 0; i < req.texts.length; i += MAX_TEXTS) {
    out.push(
      JSON.stringify({
        apiVersion: req.dimensions === undefined ? 1 : 2,
        requestId: idOf(ids()),
        job: 'embed',
        priority: req.priority ?? 'background',
        texts: req.texts.slice(i, i + MAX_TEXTS),
        ...(req.dimensions !== undefined ? { dimensions: req.dimensions } : {}),
      }),
    );
  }
  return out;
}

export function transcribeJson(req: TranscribeRequest, requestId?: string): string {
  if (req.language !== undefined && !TRANSCRIBE_LANGUAGES.includes(req.language)) {
    throw new AiHubError('invalid', 'The language must be en, ur or ar, or left out.');
  }
  return JSON.stringify({
    apiVersion: req.language !== undefined ? 3 : req.segments ? 2 : 1,
    requestId: idOf(requestId ?? req.requestId),
    job: 'transcribe',
    priority: req.priority ?? 'foreground',
    fileName: req.fileName,
    mime: req.mime,
    ...(req.segments ? { segments: true } : {}),
    ...(req.language !== undefined ? { language: req.language } : {}),
  });
}

function unreadable(): AiHubError {
  return new AiHubError('provider-error', "AI hub sent a reply this app couldn't read. Update AI hub or this app.");
}

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function objectOf(json: string): Record<string, unknown> {
  let v: unknown;
  try {
    v = JSON.parse(json);
  } catch {
    throw unreadable();
  }
  if (!isObject(v)) throw unreadable();
  return v;
}

export function parseChat(json: string): ChatReply {
  const o = objectOf(json);
  if (typeof o.model !== 'string' || !Array.isArray(o.toolCalls)) throw unreadable();
  const usage = isObject(o.usage) ? o.usage : {};
  return {
    text: typeof o.text === 'string' ? o.text : null,
    toolCalls: o.toolCalls.filter(isObject).map((c) => ({
      id: typeof c.id === 'string' ? c.id : '',
      name: typeof c.name === 'string' ? c.name : '',
      args: isObject(c.args) ? c.args : {},
    })),
    usage: { inputTokens: num(usage.inputTokens), cachedTokens: num(usage.cachedTokens), outputTokens: num(usage.outputTokens) },
    model: o.model,
    ...(isObject(o.raw) && o.raw.role === 'assistant' ? { raw: o.raw as ChatMessage } : {}),
    ...(o.service === 'groq' || o.service === 'gemini' ? { service: o.service } : {}),
  };
}

export function decodeVector(b64: string): Float32Array {
  let bin: string;
  try {
    bin = atob(b64);
  } catch {
    throw unreadable();
  }
  if (bin.length % 4 !== 0) throw unreadable();
  const view = new DataView(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) view.setUint8(i, bin.charCodeAt(i));
  const out = new Float32Array(bin.length / 4);
  for (let i = 0; i < out.length; i++) out[i] = view.getFloat32(i * 4, true);
  return out;
}

export function parseEmbed(json: string, expected: number): EmbedReply {
  const o = objectOf(json);
  if (!Array.isArray(o.vectorsB64) || typeof o.model !== 'string' || o.vectorsB64.length !== expected) throw unreadable();
  const vectors = o.vectorsB64.map((v) => {
    if (typeof v !== 'string') throw unreadable();
    return decodeVector(v);
  });
  const dims = num(o.dims);
  if (dims <= 0 || vectors.some((v) => v.length !== dims)) throw unreadable();
  return { vectors, dims, model: o.model };
}

// One reply, one model: if the hub's Embeddings model changed between two batches of one request, the vectors cannot be
// compared and the merged reply could name only one of the models, so the request fails and the caller tries again.
export function mergeEmbeds(parts: EmbedReply[]): EmbedReply {
  const first = parts[0];
  if (!first || parts.some((p) => p.dims !== first.dims)) throw unreadable();
  if (parts.some((p) => p.model !== first.model)) {
    throw new AiHubError('provider-error', 'The embedding model in AI hub changed during this request. Try again.');
  }
  return { vectors: parts.flatMap((p) => p.vectors), dims: first.dims, model: first.model };
}

export function parseTranscribe(json: string, segments: boolean): TranscribeReply {
  const o = objectOf(json);
  if (typeof o.text !== 'string') throw unreadable();
  if (!segments) return { text: o.text };
  if (!Array.isArray(o.segments)) throw unreadable();
  return {
    text: o.text,
    segments: o.segments.map((s) => {
      if (!isObject(s) || typeof s.text !== 'string' || typeof s.start !== 'number' || typeof s.end !== 'number') throw unreadable();
      return { start: s.start, end: s.end, text: s.text };
    }),
  };
}
