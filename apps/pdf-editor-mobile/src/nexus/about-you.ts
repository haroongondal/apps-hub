import { OWNER_NAME, type AskContext } from '@apps-hub/knowledge-core';
import type { SqlPort } from '@apps-hub/library-core';

import type { Cv } from '../cv/model.ts';

type MetaDb = Pick<SqlPort, 'first' | 'run'>;

const MAX_NAME = 120;
const MAX_CVS = 3;
const MAX_CV_CHARS = 6000;
const UPSERT = 'INSERT INTO kn_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value';

export const NAME_NUDGE = 'Tell Nexus your name in AI settings, under About you, so it can tell your documents from other people\'s.';

/** What else Nexus knows about the owner is in knowledge-core memory.ts, a line each. */
export async function readName(db: MetaDb): Promise<string> {
  return ((await db.first('SELECT value FROM kn_meta WHERE key = ?', [OWNER_NAME]))?.value as string | undefined) ?? '';
}

export async function saveName(db: MetaDb, name: string): Promise<void> {
  await db.run(UPSERT, [OWNER_NAME, name.trim().slice(0, MAX_NAME)]);
}

export function cvText(cv: Cv): string {
  const lines = [cv.name, cv.title, ...cv.contact];
  for (const s of cv.sections) {
    lines.push(`${s.heading}:`);
    for (const e of s.entries) lines.push([e.title, e.subtitle, e.dates].filter(Boolean).join(', '), ...e.lines);
  }
  return lines.filter(Boolean).join('\n').slice(0, MAX_CV_CHARS);
}

/** The owner's name and CVs go to the model with a question about them; both stay on the phone until then. */
export async function askContext(db: MetaDb, cvs: () => Promise<Cv[]>): Promise<AskContext> {
  const name = await readName(db);
  const list = await cvs().catch((err) => {
    console.warn('Nexus could not read the saved CVs for Ask', err);
    return [] as Cv[];
  });
  return {
    about: { name: name || undefined },
    extras: list.slice(0, MAX_CVS).map((cv) => ({ id: `cv:${cv.id}`, title: `CV: ${cv.name}`, text: cvText(cv) })),
  };
}
