import {
  AiError,
  answerMessages,
  cryptoNonce,
  EMBED_DIMS,
  EMBED_MODEL,
  extractMessages,
  IMAGE_PROMPT,
  unit,
  type AiPort,
  type ChatText,
  type NonceSource,
  type Segment,
} from '@apps-hub/knowledge-core';
import {
  errorFrom,
  type ChatReply,
  type ChatRequest,
  type EmbedReply,
  type EmbedRequest,
  type ErrorKind,
  type TranscribeLanguage,
  type TranscribeReply,
  type TranscribeRequest,
  type VisionRequest,
} from 'ai-hub-client/src/contract.ts';

import { BUSY_LINE, HUB_COPY, hubStateOf, OFFLINE_LINE, WAITING_LINE, type HubState } from './hub-state.ts';

export interface Hub {
  chat(req: ChatRequest): Promise<ChatReply>;
  vision(req: VisionRequest): Promise<ChatReply>;
  embed(req: EmbedRequest): Promise<EmbedReply>;
  transcribe(req: TranscribeRequest): Promise<TranscribeReply>;
}

export type AiSource = 'hub' | 'none';

export interface ImageFile {
  uri: string;
  size: number;
}

export interface AudioFile {
  uri: string;
  name: string;
  type: string;
  /** The spoken language the owner picked for this recording; left out for Auto. */
  language?: TranscribeLanguage;
}

export interface NexusAi extends AiPort {
  transcribe(file: AudioFile): Promise<Segment[]>;
  /** Reads a photo with the fixed image prompt, or with `prompt` (a fixed prompt of Nexus's own, never the owner's or another app's text). */
  readImage(file: ImageFile, prompt?: string): Promise<string>;
  /** One chat turn for other features (the CV maker, minutes). `json` asks for one JSON object. */
  complete(system: string, user: string, json: boolean): Promise<string>;
  /** The secure random code for the fences of prompts built outside this port (minutes, receipts). */
  nonce?: NonceSource;
}

export const HUB_MAX_IMAGE = 7 * 1024 * 1024;
export const HUB_MAX_TOKENS = 8192; // the hub's cap; its default of 2048 would cut a long graph or minutes reply

const TOO_LONG = new AiError('too_long', 'This is too long or too big for the AI service to take in one go.');

// What the owner sees. The hub's own wording and error kinds never reach a screen.
const PLAIN: Partial<Record<ErrorKind, AiError>> = {
  busy: new AiError('rate', BUSY_LINE),
  // The hub reports an offline phone and a failing service alike as provider-error; toAiError asks the phone which it was. 'unanswered' pauses the queue without an attempt, but only for a few pauses per item (knowledge-core MAX_PAUSES): then it counts, so a request that never works ends as failed.
  // A timeout is billed at the hub, so nothing sends it again by itself: not the queue, not minutes, not Ask (knowledge-core).
  timeout: new AiError('timeout', 'The AI service took too long.'),
  // The service may have done the work before the line went, so this counts as an attempt too.
  dropped: new AiError('dropped', 'The connection was lost. Nexus tries again.'),
  'provider-error': new AiError('unanswered', WAITING_LINE),
  cancelled: new AiError('server', 'The request was stopped. Nexus tries again.'),
  'too-large': TOO_LONG, // from the service, or from the client's own limits on a text, a photo or a recording
  invalid: new AiError('bad_request', "Nexus sent a request the AI service couldn't use."),
};

// 'offline' pauses the queue with no limit: the item waits for the connection and never fails because of it.
const OFFLINE = new AiError('offline', OFFLINE_LINE);

// An AI hub from before it had a kind for this reports it as provider-error, like a service that is away; only its opening words tell them apart.
const REFUSED_SIZE = /^\w+ rejected the request \(HTTP 413\)/;

// 'auth' pauses the queue without using up an attempt: the owner has to act, and retrying will not help.
export function toAiError(e: unknown, onState?: (state: HubState) => void, offline?: () => boolean): AiError {
  if (e instanceof AiError) return e;
  const { kind, message } = errorFrom(e);
  const state = hubStateOf(kind);
  if (state) {
    onState?.(state);
    return new AiError('auth', HUB_COPY[state].title);
  }
  if (kind === 'provider-error' && offline?.()) return OFFLINE;
  const plain = kind === 'provider-error' && REFUSED_SIZE.test(message) ? TOO_LONG : PLAIN[kind];
  return new AiError(plain?.kind ?? 'server', plain?.message ?? 'The AI service had a problem. Nexus tries again.');
}

// The hub has no JSON mode, so a model may wrap the object in a code fence or a sentence.
export const jsonPart = (text: string): string => {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  return start >= 0 && end > start ? text.slice(start, end + 1) : text;
};

function textOf(reply: ChatReply): string {
  if (typeof reply.text !== 'string') throw new AiError('bad_reply', 'The AI service sent an empty reply.');
  return reply.text;
}

export interface HubAiOptions {
  hub: Hub;
  /** AI hub answered ('ready') or said what the owner has to do. */
  onState?: (state: HubState) => void;
  /** True when the phone itself has no connection; left out, a failed call is always AI hub's. */
  offline?: () => boolean;
  /** A chat or embed returned a real result: AI hub holds a key and works for Nexus. */
  onWorked?: () => void;
  /** Where each prompt's fence code comes from; crypto.getRandomValues when left out. */
  nonce?: NonceSource;
}

export function hubAi({ hub, onState, offline, onWorked, nonce = cryptoNonce }: HubAiOptions): NexusAi {
  async function run<T>(call: () => Promise<T>): Promise<T> {
    try {
      const out = await call();
      onState?.('ready');
      return out;
    } catch (e) {
      throw toAiError(e, onState, offline);
    }
  }

  const chat = (messages: ChatText[], priority?: 'background') =>
    hub.chat({ messages, maxTokens: HUB_MAX_TOKENS, ...(priority ? { priority } : {}) }).then(textOf).then((text) => {
      if (text.trim() !== '') onWorked?.();
      return text;
    });

  return {
    nonce,
    embed: (texts) =>
      run(async () => {
        const reply = await hub.embed({ texts, dimensions: EMBED_DIMS });
        // Another vector size or model would silently break search; the owner chooses the model in AI hub, so this waits for them instead of failing the item.
        if (reply.dims !== EMBED_DIMS || reply.model !== EMBED_MODEL) {
          throw new AiError('auth', 'AI hub is using another Embeddings model. In AI hub, set Embeddings to gemini-embedding-001.');
        }
        // A hub fault the owner cannot fix: it counts as an attempt instead of waiting for them.
        if (reply.vectors.length !== texts.length) throw new AiError('bad_reply', 'AI hub sent the wrong number of embeddings. Nexus tries again.');
        if (reply.vectors.length > 0) onWorked?.();
        return reply.vectors.map(unit);
      }),

    extract: (segments, factsOnly) =>
      run(async () => {
        const text = await chat(extractMessages(segments, nonce, factsOnly), 'background');
        try {
          return JSON.parse(jsonPart(text)) as unknown;
        } catch {
          throw new AiError('bad_reply', 'The AI service sent a graph Nexus could not read.');
        }
      }),

    answer: (question, sources, opts) => run(() => chat(answerMessages(question, sources, { ...opts, nonce }))),

    complete: (system, user, json) =>
      run(async () => {
        const text = await chat([
          { role: 'system', content: system },
          { role: 'user', content: user },
        ]);
        return json ? jsonPart(text) : text;
      }),

    readImage: (file, prompt = IMAGE_PROMPT) =>
      run(async () => {
        if (file.size > HUB_MAX_IMAGE) throw new AiError('bad_request', 'That photo is too large to read. Use a smaller one.');
        return hub.vision({ messages: [{ role: 'user', content: prompt }], image: file.uri, mime: 'image/jpeg', maxTokens: HUB_MAX_TOKENS }).then(textOf);
      }),

    transcribe: (file) =>
      run(async (): Promise<Segment[]> => {
        const reply = await hub.transcribe({ file: file.uri, fileName: file.name, mime: file.type, segments: true, ...(file.language ? { language: file.language } : {}) });
        return (reply.segments ?? []).map((s) => ({ text: s.text.trim(), locator: { startSec: s.start, endSec: s.end } }));
      }),
  };
}
