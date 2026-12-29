import { neutral } from './fence.ts';

/** A line sent to the AI. `author` is set only for words a person or a document wrote; left out, an AI wrote them. */
export interface SentText {
  text: string;
  author?: 'person';
}

// The kinds and apps whose stored text no AI wrote. Everything else counts as an AI's own, also a kind added later: photos and scans
// (an AI reads their pictures), Deputy runs, CVs, and whatever Nexus makes from an item (ideas, minutes).
const WRITTEN_KINDS: readonly string[] = ['note', 'pdf', 'article', 'audio'];
const WRITTEN_APPS: readonly string[] = ['inflow', 'clipboard'];
export const writtenByPeople = (kind: string, app: string | null): boolean => WRITTEN_KINDS.includes(kind) && (app === null || WRITTEN_APPS.includes(app));

// The same rules as packages/ui markdown.ts, which reads the answer: where the two disagree, the address is only not tappable.
const TAIL = /[.,;:!?'"\u00BB\u201D*\]\u06D4\u060C]$/;
const isPlain = (url: string) => /^https?:\/\/[a-z0-9._-]+(?::\d+)?(?:[/?#]\S*)?$/i.test(url) && !/[\p{C}\p{Z}]/u.test(url);

/**
 * The web addresses an answer may offer to open: those that stand word for word in what was sent and that no AI wrote. A document can
 * tell an AI to make up an address with private facts in it, while it is indexed as well as in an answer.
 */
export function addressesIn(sent: readonly SentText[]): string[] {
  const out = new Set<string>();
  for (const { text } of sent.filter((s) => s.author === 'person')) {
    for (const [found] of neutral(text).matchAll(/https?:\/\/[^\s<>]+/gi)) {
      let url = found;
      while (TAIL.test(url) || (url.endsWith(')') && url.split(')').length > url.split('(').length)) url = url.slice(0, -1);
      if (isPlain(url)) out.add(url);
    }
  }
  return [...out];
}
