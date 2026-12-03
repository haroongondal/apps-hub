import type { ImportPreview } from './service.ts';

const logins = (n: number) => `${n} ${n === 1 ? 'login' : 'logins'}`;

// What the Import screen says about a picked file. A file with no logins in it (only cards or notes, or empty) offers no Import button.
export function importCopy(p: ImportPreview): { found: string; button: string | null; done: string } {
  const merged = p.merged === 0 ? '' : `, ${p.merged} ${p.merged === 1 ? 'duplicate' : 'duplicates'} merged`;
  const review = p.flagged === 0 ? '' : `, ${p.flagged} ${p.flagged === 1 ? 'needs' : 'need'} review`;
  return {
    found: p.added === 0 ? 'This file has no logins to import.' : `${logins(p.added + p.merged)} found${merged}${review}.`,
    button: p.added === 0 ? null : `Import ${logins(p.added)}`,
    done: `Imported ${logins(p.added)}.`,
  };
}
