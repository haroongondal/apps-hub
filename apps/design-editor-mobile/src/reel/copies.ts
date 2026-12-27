import type { CopyAsk, PhotoCopies } from '@apps-hub/media-core';

// Every copy the reel needs, one at a time. The phone answers at once for a copy it still has and makes the others again, so
// the reel never reads a file its cache no longer holds. A copy that cannot be made is null: the photo is used as it is.
export async function freshCopies(asks: CopyAsk[], make: (a: CopyAsk) => Promise<PhotoCopies[string]>): Promise<PhotoCopies> {
  const out: PhotoCopies = {};
  for (const a of asks) out[a.key] = await make(a).catch(() => null);
  return out;
}
