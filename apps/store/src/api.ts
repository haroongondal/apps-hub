import { StoreManifestSchema, type StoreManifest } from '@apps-hub/store-manifest';
import { z } from 'zod';

z.config({ jitless: true });

export interface Credentials {
  apiUrl: string;
  token: string;
}

const base = (c: Credentials) => c.apiUrl.replace(/\/$/, '');
const headers = (c: Credentials) => ({ authorization: `Bearer ${c.token}` });

export async function fetchManifest(c: Credentials): Promise<StoreManifest> {
  const res = await fetch(`${base(c)}/manifest.json`, { headers: headers(c) });
  if (res.status === 401) throw new Error('Token rejected. Sign out and enter the current token.');
  if (!res.ok) throw new Error(`Manifest request failed (HTTP ${res.status})`);
  const unreadable = (where: string) => new Error(`The app list from the server could not be read (${where}). Update Store, then try again.`);
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    throw unreadable('it is not JSON');
  }
  // The list screen shows this message, so never zod's issue dump: one plain sentence and where it broke.
  const parsed = StoreManifestSchema.safeParse(body);
  if (!parsed.success) throw unreadable(`at ${parsed.error.issues[0]?.path.join('.') || 'the top'}`);
  return parsed.data;
}

export async function signUrl(c: Credentials, path: string): Promise<string> {
  const res = await fetch(`${base(c)}/sign`, {
    method: 'POST',
    headers: { ...headers(c), 'content-type': 'application/json' },
    body: JSON.stringify({ path }),
  });
  if (!res.ok) throw new Error(`Could not sign download URL (HTTP ${res.status})`);
  const url = ((await res.json().catch(() => null)) as { url?: unknown } | null)?.url;
  if (typeof url !== 'string' || !/^https?:\/\//.test(url)) throw new Error('The server did not send a download link. Try again.');
  return url;
}
