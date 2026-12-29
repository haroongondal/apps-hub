// A link from outside (the widget, a launcher shortcut, Jarvis) that leads to a tab closes every screen above the tabs. A screen that holds something
// unsaved says so here, and app/+native-intent.ts asks it before the link goes on.

/** Whether the screen may close. It asks the owner itself. */
export type MayClose = () => Promise<boolean>;

const holding = new Set<MayClose>();

/** For as long as something is unsaved. Returns the release. */
export function holdOpen(mayClose: MayClose): () => void {
  holding.add(mayClose);
  return () => {
    holding.delete(mayClose);
  };
}

// expo-router puts these on top of what is open. Any other link counts as one to a tab, so a new one asks rather than loses something.
const ON_TOP = ['meeting', 'scan/capture', 'share', 'item'];

export const closesScreens = (link: string): boolean =>
  !ON_TOP.includes(
    link
      .replace(/^(?:[a-z]+:)?\/*/i, '')
      .replace(/[?#].*$/, '')
      .replace(/\/+$/, ''),
  );

let asking: Promise<boolean> | null = null;

async function ask(): Promise<boolean> {
  for (const mayClose of [...holding]) if (!(await mayClose())) return false;
  return true;
}

/** The link to follow, or '' to stay. Links that come while a question is open share its answer. */
export async function followLink(link: string): Promise<string> {
  if (!closesScreens(link)) return link;
  asking ??= ask().finally(() => {
    asking = null;
  });
  return (await asking) ? link : '';
}
