import type { Knowledge, Minutes, Segment } from '@apps-hub/knowledge-core';
import type { Item, Library } from '@apps-hub/library-core';

import { clockTime } from './labels.ts';

// Built only when the owner taps Export in Settings, and saved only where they pick in the system file picker.
// Nothing here is sent anywhere. Items read from other apps and items kept out of Nexus are never in the file.

export const EXPORT_WARNING = 'This file is plain text. Anyone who opens it can read your notes and transcripts.';
export const EXPORT_MIME = 'text/markdown';
const PAGE = 100;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const KIND: Record<Item['kind'], string> = { note: 'Note', audio: 'Recording', image: 'Photo', pdf: 'PDF', scan: 'Scan', article: 'Article' };
const DOCUMENTS: readonly Item['kind'][] = ['pdf', 'scan', 'image', 'article'];

export interface ExportPort {
  /** The owner's own items (never ones read from other apps), last added first, a page at a time. */
  items(offset: number, limit: number): Promise<Item[]>;
  excluded(): Promise<Set<string>>;
  tags(itemId: string): Promise<string[]>;
  /** A note's own text, as the owner wrote it. */
  note(itemId: string): Promise<string | null>;
  minutes(itemId: string): Promise<Minutes | null>;
  /** What Nexus transcribed or read from the item, with times or pages. */
  segments(itemId: string): Promise<Segment[]>;
}

/** The port over Nexus's own store: own items only (`ownOnly`), kept-out ids from Knowledge; `note` reads a note's file. */
export function libraryPort(lib: Library, kn: Knowledge, note: (itemId: string) => Promise<string | null>): ExportPort {
  return {
    items: (offset, limit) => lib.list({ everywhere: true, ownOnly: true, sort: 'created', offset, limit }),
    excluded: () => kn.excludedIds(),
    tags: async (id) => (await lib.tagsFor(id)).map((t) => t.name),
    note,
    minutes: async (id) => (await kn.minutes(id))?.minutes ?? null,
    segments: (id) => kn.segmentsOf(id),
  };
}

export interface ExportOptions {
  /** "Include text read from documents": off by default. */
  documentText: boolean;
  now: number;
}

export const dayText = (ms: number): string => {
  const d = new Date(ms);
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
};

const two = (n: number) => String(n).padStart(2, '0');
export const exportFileName = (now: number): string => {
  const d = new Date(now);
  return `Nexus notes ${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}.md`;
};

// A title is one line; the text itself is written exactly as stored.
const oneLine = (s: string) => s.replace(/[\r\n]+/g, ' ').trim();
const times = (cites: { startSec: number }[]) => (cites.length ? ` (${cites.map((c) => clockTime(c.startSec)).join(', ')})` : '');

function minutesBlock(m: Minutes): string[] {
  const out = ['### Minutes', '', '**Summary**', '', m.summary.trim()];
  if (m.decisions.length) out.push('', '**Decisions**', '', ...m.decisions.map((d) => `- ${oneLine(d.text)}${times(d.cites)}`));
  if (m.actions.length) {
    out.push('', '**Action items**', '', ...m.actions.map((a) => `- ${oneLine(a.text)}${[a.owner, a.due].filter((x) => x && x.trim()).map((x) => ` · ${oneLine(x as string)}`).join('')}${times(a.cites)}`));
  }
  return out;
}

function segmentLine(s: Segment): string {
  const text = s.text.trim();
  if (s.locator && 'startSec' in s.locator) return `[${clockTime(s.locator.startSec)}] ${text}`;
  if (s.locator && 'page' in s.locator) return `Page ${s.locator.page}\n\n${text}`;
  return text;
}

async function itemBlock(port: ExportPort, item: Item, opts: ExportOptions): Promise<string | null> {
  const body: string[] = [];
  if (item.kind === 'note') {
    const text = await port.note(item.id);
    if (text && text.trim()) body.push(text.replace(/\s+$/, ''));
  }
  const minutes = await port.minutes(item.id);
  if (minutes) body.push(...(body.length ? [''] : []), ...minutesBlock(minutes));
  const reads = item.kind === 'audio' || (opts.documentText && DOCUMENTS.includes(item.kind));
  if (reads) {
    const lines = (await port.segments(item.id)).filter((s) => s.text.trim()).map(segmentLine);
    if (lines.length) body.push(...(body.length ? [''] : []), item.kind === 'audio' ? '### Transcript' : '### Text read from it', '', lines.join(item.kind === 'audio' ? '\n' : '\n\n'));
  }
  if (!body.length) return null;
  const tags = await port.tags(item.id);
  const meta = [KIND[item.kind], `added ${dayText(item.createdAt)}`, ...(tags.length ? [`tags: ${tags.map(oneLine).join(', ')}`] : [])].join(' · ');
  return [`## ${oneLine(item.title) || 'Untitled'}`, '', `_${meta}_`, '', ...body, '', '---', ''].join('\n');
}

/** The export as pieces, the header first and then one piece per item, so a large library is read a page at a time. */
export async function* exportPieces(port: ExportPort, opts: ExportOptions): AsyncGenerator<string> {
  yield ['# Nexus notes', '', `Exported ${dayText(opts.now)}, newest first.`, '', `> ${EXPORT_WARNING}`, '', '---', ''].join('\n');
  const excluded = await port.excluded();
  let count = 0;
  for (let offset = 0; ; offset += PAGE) {
    const page = await port.items(offset, PAGE);
    for (const item of page) {
      if (excluded.has(item.id)) continue;
      const block = await itemBlock(port, item, opts);
      if (block) {
        count++;
        yield block;
      }
    }
    if (page.length < PAGE) break;
  }
  yield count ? `${count} ${count === 1 ? 'item' : 'items'}.\n` : 'Nothing to export yet.\n';
}

export async function buildExport(port: ExportPort, opts: ExportOptions): Promise<string> {
  const parts: string[] = [];
  for await (const piece of exportPieces(port, opts)) parts.push(piece);
  return parts.join('\n');
}
