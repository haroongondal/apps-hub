import { MANIFEST_PATH, StoreManifestSchema, emptyManifest, type StoreManifest } from '@apps-hub/store-manifest';

/** The live manifest and the version it was read at (the Worker's ETag; null while there is no manifest yet). */
export interface ManifestRead {
  manifest: StoreManifest;
  etag: string | null;
}

export type Fetch = (url: string, init: { method: string; headers: Record<string, string>; body?: string }) => Promise<Response>;

export const PUBLISH_ATTEMPTS = 5;

const STRONG_TAG = /^"[^"\s,]{1,128}"$/;

/**
 * The manifest's version: the Worker's own x-manifest-etag first, else the ETag with one W/ taken off (a proxy that
 * compresses the reply may weaken it; If-Match compares strongly, so a weak tag would never match). Null for anything
 * that is not one quoted tag, which the caller refuses.
 */
export function manifestVersion(headers: Headers): string | null {
  const own = headers.get('x-manifest-etag');
  if (own !== null) return STRONG_TAG.test(own) ? own : null;
  const etag = headers.get('etag')?.replace(/^W\//, '') ?? null;
  return etag !== null && STRONG_TAG.test(etag) ? etag : null;
}

/** Reads and conditionally writes `manifest.json` through the Store Worker with the release token. */
export function makeManifestApi(api: string, token: string, fetchFn: Fetch = (url, init) => fetch(url, init)) {
  const auth = { authorization: `Bearer ${token}` };
  return {
    async read(): Promise<ManifestRead> {
      const res = await fetchFn(`${api}/${MANIFEST_PATH}`, { method: 'GET', headers: auth });
      if (res.status === 404) return { manifest: emptyManifest(), etag: null };
      if (!res.ok) throw new Error(`GET manifest: ${res.status} ${await res.text()}`);
      const etag = manifestVersion(res.headers);
      // A Worker without the conditional write would take any write blind and drop another release's entry.
      if (!etag) throw new Error('GET manifest: the Store Worker sent no ETag. Deploy tools/store-api before releasing (docs/app-store.md).');
      return { manifest: StoreManifestSchema.parse(await res.json()), etag };
    },
    /** 'conflict' when the manifest is no longer the version `etag` names (another release wrote it meanwhile). */
    async write(manifest: StoreManifest, etag: string | null): Promise<'ok' | 'conflict'> {
      const res = await fetchFn(`${api}/admin/${MANIFEST_PATH}`, {
        method: 'PUT',
        headers: { ...auth, 'content-type': 'application/json', ...(etag === null ? { 'if-none-match': '*' } : { 'if-match': etag }) },
        body: JSON.stringify(manifest, null, 2),
      });
      if (res.status === 412) return 'conflict';
      if (!res.ok) throw new Error(`PUT manifest: ${res.status} ${await res.text()}`);
      return 'ok';
    },
  };
}

export type ManifestApi = ReturnType<typeof makeManifestApi>;

/**
 * Applies `change` to the live manifest and writes it only if nobody wrote in between; on a conflict it reads the new
 * manifest and applies `change` again, so a release of another app that published meanwhile keeps its entry. `change`
 * throws to give up (for example when a release of the same app took this versionCode).
 */
export async function publishManifest(
  api: Pick<ManifestApi, 'read' | 'write'>,
  change: (live: StoreManifest) => StoreManifest,
  attempts = PUBLISH_ATTEMPTS,
): Promise<StoreManifest> {
  for (let attempt = 1; attempt <= attempts; attempt++) {
    const { manifest, etag } = await api.read();
    const next = change(manifest);
    if ((await api.write(next, etag)) === 'ok') return next;
  }
  throw new Error(`The manifest kept changing while publishing (${attempts} tries). Nothing else was changed; run it again.`);
}
