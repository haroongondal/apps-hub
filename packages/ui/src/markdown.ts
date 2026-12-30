// The markdown AI answers use, read into blocks: headings, bold, lists, tables, code and links. Pure TypeScript, no React Native.
// What it does not know stays as written: single stars and underscores are never italics, because notes hold codes like *777#.

import { hasArabicScript } from './script.ts';

export interface Span {
  text: string;
  bold?: true;
  code?: true;
  /** Where the link goes: a plain http or https address. Any other address is left in `text`. A tap may open it only through addressToOpen. */
  link?: string;
}
export interface TableBlock {
  kind: 'table';
  head: Span[][];
  /** Every row has as many cells as `head`. */
  rows: Span[][][];
}
export type Block =
  | { kind: 'heading'; level: number; spans: Span[] }
  | { kind: 'text'; spans: Span[] }
  | { kind: 'item'; marker: string; depth: number; spans: Span[] }
  | { kind: 'code'; text: string }
  | { kind: 'rule' }
  | TableBlock;

// In order: an escaped mark, a line break tag, code, where bold may start, a link or picture, a bare address. The counted repeats keep odd input quick.
const INLINE =
  /\\([`*_[\]#|])|<br\s{0,3}\/?>|`([^`\n]+)`|\*\*(?=\S)|(!?)\[([^\]\n]{0,500})\]\(\s{0,3}<?((?:[^\s()<>]|\([^\s()<>]*\))+)>?(?:\s{1,3}"[^"\n]{0,300}")?\s{0,3}\)|https?:\/\/[^\s<>]+/gi;
// Where bold ends, or the line does. Looked for apart from INLINE: a search from every ** took 10 seconds in the phone's engine when thousands were never closed.
const BOLD_END = /(?<=\S)\*\*|[\n\r\u2028\u2029]/g;
const MAX_BOLD = 2000;
const TAIL = '.,;:!?\'"\u00BB\u201D*]\u06D4\u060C';

// The site's name in plain letters only: no look-alikes from another script, and no name before an @ (what stands before it looks like the site, but a tap opens
// other.example). Nowhere a character that is not drawn.
const canOpen = (url: string) => /^https?:\/\/[a-z0-9._-]+(?::\d+)?(?:[/?#]\S*)?$/i.test(url) && !/[\p{C}\p{Z}]/u.test(url);

/**
 * The address a tap may open, or null. Text inside a document can tell the AI to write an address with private facts in it, so only
 * one that `openable` holds exactly may be opened (the app lists those that stood in the sources), whatever the link is called.
 */
export const addressToOpen = (s: Pick<Span, 'link'>, openable: readonly string[] = []): string | null =>
  s.link !== undefined && openable.includes(s.link) && canOpen(s.link) ? s.link : null;

/** Where a bare address ends: the full stop or bracket after it belongs to the sentence. */
function addressEnd(url: string): number {
  let end = url.length;
  let extra = url.split(')').length - url.split('(').length;
  for (; end > 0; end--) {
    const last = url[end - 1];
    if (last === ')' && extra > 0) extra--;
    else if (!TAIL.includes(last)) break;
  }
  return end;
}

export function parseInline(src: string, bold?: true): Span[] {
  const out: Span[] = [];
  const push = (text: string, more: Omit<Span, 'text' | 'bold'> = {}) => {
    if (!text) return;
    const last = out.at(-1);
    if (last && !more.code && !more.link && !last.code && !last.link && last.bold === bold) last.text += text;
    else out.push({ text, ...(bold ? { bold } : {}), ...more });
  };
  let at = 0;
  let end = 0; // the next BOLD_END; it only moves forward, so the text is read once
  let next = 0; // where to read on, kept here because bold calls this again and moves INLINE.lastIndex
  for (;;) {
    INLINE.lastIndex = next;
    const m = INLINE.exec(src);
    if (!m) break;
    next = INLINE.lastIndex;
    const [all, escaped, code, picture, label, url] = m;
    let strong: string | undefined;
    if (all === '**') {
      const start = next;
      if (end <= start) {
        BOLD_END.lastIndex = start + 1;
        end = BOLD_END.exec(src)?.index ?? Infinity;
      }
      if (end > start + MAX_BOLD || src[end] !== '*') {
        next = m.index + 1; // not bold: the second star may start it
        continue;
      }
      strong = src.slice(start, end);
      next = end + 2;
    }
    push(src.slice(at, m.index));
    at = next;
    if (escaped) push(escaped);
    else if (code) push(code, { code: true });
    else if (strong) out.push(...parseInline(strong, true));
    else if (url) {
      const name = label.replace(/\*\*/g, '').trim() || (picture ? 'Picture' : url);
      if (canOpen(url)) push(name, { link: url });
      else push(name === url ? url : `${name} (${url})`);
    } else if (all[0] === '<') push('\n');
    else {
      const link = all.slice(0, addressEnd(all));
      if (canOpen(link)) push(link, { link });
      else push(link);
      push(all.slice(link.length));
    }
  }
  push(src.slice(at));
  return out;
}

/** The cells of one table line; a bar inside code or after a backslash is part of the cell. */
function cellsOf(line: string): string[] {
  const s = line.trim();
  const cells = [''];
  let inCode = false;
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '\\' && s[i + 1] === '|') cells[cells.length - 1] += s.slice(i, ++i + 1);
    else if (s[i] === '|' && !inCode) cells.push('');
    else {
      if (s[i] === '`') inCode = !inCode && s.indexOf('`', i + 1) > 0;
      cells[cells.length - 1] += s[i];
    }
  }
  if (s.startsWith('|')) cells.shift();
  if (cells.length > 1 && cells.at(-1) === '') cells.pop();
  return cells.map((c) => c.trim());
}

const FENCE = /^\s*```/;
const isTable = (line: string, next: string | undefined): boolean => {
  if (!next || !line.includes('|') || !next.includes('|') || !next.includes('-')) return false;
  const dashes = cellsOf(next);
  return dashes.every((c) => /^:?-+:?$/.test(c)) && dashes.length === cellsOf(line).length;
};

function headingText(s: string): string {
  const t = s.trimEnd();
  let end = t.length;
  while (t[end - 1] === '#') end--;
  return end > 0 && end < t.length && /\s/.test(t[end - 1]) ? t.slice(0, end).trimEnd() : t; // "## Title ##", but not "About C#"
}

// Every cell is a view with its own text: a table of 200 by 200 froze a phone for seconds, each time the answer was shown. Beyond this a table
// stays the text it came as. The cells of one answer are counted together.
export const MAX_COLUMNS = 20;
export const MAX_CELLS = 600;

export function parseMarkdown(text: string): Block[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const out: Block[] = [];
  let para: string[] = [];
  let indents: number[] = [];
  let cellsLeft = MAX_CELLS;
  const flush = () => {
    if (para.length) out.push({ kind: 'text', spans: parseInline(para.join('\n')) });
    para = [];
  };
  const add = (b: Block) => {
    flush();
    out.push(b);
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (FENCE.test(line)) {
      const start = i + 1;
      do i++;
      while (i < lines.length && !FENCE.test(lines[i]));
      add({ kind: 'code', text: lines.slice(start, i).join('\n') });
      continue;
    }
    if (!line.trim()) {
      flush();
      continue;
    }
    if (/^ {0,3}-{3,}\s*$/.test(line)) {
      add({ kind: 'rule' });
      continue;
    }
    const heading = /^ {0,3}(#{1,6})\s+(\S.*)$/.exec(line);
    if (heading) {
      add({ kind: 'heading', level: heading[1].length, spans: parseInline(headingText(heading[2])) });
      continue;
    }
    if (isTable(line, lines[i + 1])) {
      const head = cellsOf(line);
      let end = i + 2;
      while (end < lines.length && lines[end].includes('|') && !FENCE.test(lines[end])) end++;
      const cells = head.length * (end - i - 1);
      if (head.length > MAX_COLUMNS || cells > cellsLeft) {
        para.push(...lines.slice(i, end));
      } else {
        cellsLeft -= cells;
        const rows = lines.slice(i + 2, end).map((row) => {
          const own = cellsOf(row);
          return head.map((_, n) => parseInline(n === head.length - 1 ? own.slice(n).join(' | ') : (own[n] ?? '')));
        });
        add({ kind: 'table', head: head.map((c) => parseInline(c)), rows });
      }
      i = end - 1;
      continue;
    }
    const indent = /^[ \t]*/.exec(line)![0].replace(/\t/g, '    ').length;
    const last = para.length ? undefined : out.at(-1);
    const item = /^[ \t]*([-*\u2022]|\d{1,3}[.)])[ \t]+(\S.*)$/.exec(line);
    if (item) {
      if (last?.kind !== 'item') indents = [];
      while (indents.length && indents[indents.length - 1] > indent) indents.pop();
      if (indents.at(-1) !== indent) indents.push(indent);
      add({ kind: 'item', marker: /\d/.test(item[1]) ? item[1] : '\u2022', depth: indents.length - 1, spans: parseInline(item[2]) });
    } else if (last?.kind === 'item' && indent >= 2) {
      last.spans.push(...parseInline(`\n${line.trim()}`));
    } else para.push(line);
  }
  flush();
  return out;
}

export const textOfSpans = (spans: readonly Span[]): string => spans.map((s) => s.text).join('');

/** A link is always read with its address, so a friendly name cannot hide where it goes. */
export const linkLabel = (s: Pick<Span, 'text' | 'link'>): string => (!s.link || s.link === s.text ? s.text : `${s.text} (${s.link})`);

/** True when the first letter is Arabic script, so an Urdu list has its marks on the right. */
export function readsRightToLeft(spans: readonly Span[]): boolean {
  return hasArabicScript(/\p{L}/u.exec(textOfSpans(spans))?.[0]);
}

/** "Bill: Gas, Due: 3 Jan", so a screen reader says what each value is. */
export function rowLabel(t: TableBlock, row: number): string {
  return t.rows[row]
    .map((c, i) => [textOfSpans(t.head[i]), c.map(linkLabel).join('')])
    .filter(([, value]) => value !== '')
    .map(([name, value]) => (name ? `${name}: ${value}` : value))
    .join(', ');
}

const MIN_COLUMN = 64;
const MAX_COLUMN = 240;

/** A width for each column from its longest line, at normal text size. */
export function columnWidths(t: TableBlock): number[] {
  return t.head.map((h, i) => {
    const longest = Math.max(...[h, ...t.rows.map((r) => r[i])].flatMap((c) => c.map(linkLabel).join('').split('\n').map((l) => l.length)));
    return Math.min(MAX_COLUMN, Math.max(MIN_COLUMN, Math.round(longest * 8.5) + 24));
  });
}
