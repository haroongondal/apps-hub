import { randomBytes } from 'strongroom-core/src/crypto.ts';
import { fromBase64, toBase64, tokenHash } from 'strongroom-core/src/format.ts';
import { BASE64_32_BYTES } from './auth.ts';
import { cancelLostRequestByToken, claimLostRequest, confirmLostRequest, getEscrow, getLostRequest, livingLostRequests, takeLostSourceTurn, type Db } from './db.ts';

export interface Mailer { send(to: string, subject: string, text: string): Promise<void> }

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
// An unconfirmed request lives this long, and its link confirms only until then.
const CONFIRM_TTL_MS = DAY_MS;
// Unconfirmed requests side by side; with one turn an hour per network, filling them takes 5 networks.
const LIVE_CAP = 5;
const SOURCE_WINDOW_MS = HOUR_MS;
const enc = new TextEncoder();
// Long enough that a device which only just finished recovering still has time to call /lost/release; short enough that an abandoned or already-used request doesn't block a real future recovery forever.
const RELEASE_GRACE_MS = 7 * DAY_MS;
export const link = (publicUrl: string | undefined, path: string, token: Uint8Array) => `${publicUrl ?? ''}${path}?t=${encodeURIComponent(toBase64(token))}`;

// Only the hash is ever compared, so any sane length is fine; Task 15's claim isn't 32 bytes.
export function claimBytesOf(claim: unknown): Uint8Array | null {
  if (typeof claim !== 'string' || claim.length < 24 || claim.length > 88 || claim.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(claim)) return null;
  try {
    const bytes = fromBase64(claim);
    return bytes.length >= 16 && bytes.length <= 64 ? bytes : null;
  } catch {
    return null;
  }
}

export type LostRequestResult = 'ok' | 'too-soon' | 'full';

// The network's turn is taken before anything is read, so a 'too-soon' never says whether email recovery is on.
// Claiming before mailing keeps the cap atomic across concurrent callers.
export async function requestLostAccess(db: Db, claimHash: string, source: string, now: number, mail: Mailer | undefined, publicUrl: string | undefined): Promise<LostRequestResult> {
  if (!BASE64_32_BYTES.test(claimHash)) return 'ok';
  if (!(await takeLostSourceTurn(db, tokenHash(enc.encode(`strongroom/v1/lost-source ${source}`)), now, SOURCE_WINDOW_MS))) return 'too-soon';
  const escrow = await getEscrow(db);
  if (!escrow) return 'ok';
  const token = randomBytes(32);
  if (!(await claimLostRequest(db, claimHash, tokenHash(token), now, CONFIRM_TTL_MS, RELEASE_GRACE_MS, LIVE_CAP))) return 'full';
  const text = [
    'Someone asked to recover your Strongroom vault with your email code.',
    '',
    `If it was you, open this link to start the 24-hour wait: ${link(publicUrl, '/v1/lost/confirm', token)}`,
    '',
    "If you didn't ask for this, ignore this email and don't open the link. Nothing happens without it, and the link stops working after 24 hours.",
  ].join('\n');
  try {
    await mail!.send(escrow.email, 'Strongroom: confirm you lost access', text);
  } catch {
    // The request stays; it ends unconfirmed after 24 hours.
  }
  return 'ok';
}

export async function confirmLostAccess(db: Db, token: string, now: number, mail: Mailer | undefined, publicUrl: string | undefined): Promise<boolean> {
  if (!BASE64_32_BYTES.test(token)) return false;
  const ok = await confirmLostRequest(db, tokenHash(fromBase64(token)), now, now + DAY_MS, CONFIRM_TTL_MS);
  if (!ok) return false;
  try {
    const escrow = await getEscrow(db);
    if (escrow) await mail!.send(escrow.email, 'Strongroom: lost-access confirmed', `Wasn't you? Cancel it: ${link(publicUrl, '/v1/lost/cancel', fromBase64(token))}`);
  } catch {
    // The 24-hour wait already started; a failed notice doesn't undo that.
  }
  return true;
}

export async function cancelLostAccessByToken(db: Db, token: string): Promise<void> {
  if (!BASE64_32_BYTES.test(token)) return;
  await cancelLostRequestByToken(db, tokenHash(fromBase64(token)));
}

// Pending while any request is living; the release time is the soonest confirmed one, or null while none is confirmed.
export async function lostAccessStatus(db: Db, now: number): Promise<{ escrow: boolean; pending: { releaseAt: number | null } | null }> {
  const escrow = await getEscrow(db);
  const living = await livingLostRequests(db, now, CONFIRM_TTL_MS, RELEASE_GRACE_MS);
  const confirmed = living.map((r) => r.releaseAt).filter((t): t is number => t !== null);
  return { escrow: escrow !== null, pending: living.length ? { releaseAt: confirmed.length ? Math.min(...confirmed) : null } : null };
}

export async function releaseLostAccess(db: Db, claim: string, now: number): Promise<{ state: 'ready'; blob: string } | { state: 'waiting'; releaseAt: number | null }> {
  const claimBytes = claimBytesOf(claim);
  if (claimBytes) {
    const req = await getLostRequest(db, tokenHash(claimBytes));
    // Past its grace a released request is spent, and looks like no request.
    if (req && !req.cancelled && (req.releaseAt === null || now < req.releaseAt + RELEASE_GRACE_MS)) {
      if (req.releaseAt !== null && now >= req.releaseAt) {
        const escrow = await getEscrow(db);
        if (escrow) return { state: 'ready', blob: escrow.blob };
      }
      return { state: 'waiting', releaseAt: req.releaseAt };
    }
  }
  return { state: 'waiting', releaseAt: null };
}
