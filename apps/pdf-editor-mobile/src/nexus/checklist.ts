export interface CheckItem {
  /** Which line of the note it is, from 0. */
  line: number;
  text: string;
  done: boolean;
}

// "- [ ] milk", "* [x] eggs": the mark, then the words. Keep and other note apps write lists this way.
const ITEM = /^(\s*[-*+]\s+\[)([ xX])(\]\s+)(\S.*?)\s*$/;

export const checkItems = (text: string): CheckItem[] =>
  text.split('\n').flatMap((l, line) => {
    const m = ITEM.exec(l);
    return m ? [{ line, text: m[4], done: m[2] !== ' ' }] : [];
  });

/** The note with that line's mark changed, and every other character as it was. */
export function toggleItem(text: string, line: number): string {
  const lines = text.split('\n');
  const m = ITEM.exec(lines[line] ?? '');
  if (!m) return text;
  const at = m[1].length;
  lines[line] = lines[line].slice(0, at) + (m[2] === ' ' ? 'x' : ' ') + lines[line].slice(at + 1);
  return lines.join('\n');
}

/** A line without its box, for the note's title. */
export const withoutBox = (line: string): string => ITEM.exec(line)?.[4] ?? line;
