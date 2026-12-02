/** Download size on the list and the mobile-data question. Pure, so node tests cover it. */

export const MOBILE_DATA_ASK = { confirm: 'Download now', cancel: 'Wait for Wi-Fi' } as const;

/** Plain megabytes ("59 MB"); anything under a megabyte reads "1 MB" so a size never shows as 0. */
export function formatSize(bytes: number): string {
  return `${Math.max(1, Math.round(bytes / 1e6))} MB`;
}

export interface SizedApp {
  name: string;
  sizeBytes: number | null;
}

export interface MeteredAsk {
  title: string;
  message: string;
  confirm: string;
  cancel: string;
}

/**
 * The question to ask before a download starts, or null when none is needed (Wi-Fi, or the network type is unknown).
 * One app asks with its own size; an update queue asks once with the total and the count.
 */
export function meteredAsk(metered: boolean, apps: readonly SizedApp[]): MeteredAsk | null {
  if (!metered || apps.length === 0) return null;
  const sized = apps.filter((a): a is { name: string; sizeBytes: number } => a.sizeBytes !== null && a.sizeBytes > 0);
  const total = sized.reduce((sum, a) => sum + a.sizeBytes, 0);
  const known = sized.length === apps.length;
  if (apps.length === 1) {
    const message = known
      ? `This is ${formatSize(total)} on mobile data. Download now or wait for Wi-Fi?`
      : 'This download uses mobile data. Download now or wait for Wi-Fi?';
    return { title: `Download ${apps[0].name}?`, message, ...MOBILE_DATA_ASK };
  }
  const message = known
    ? `These ${apps.length} updates are ${formatSize(total)} on mobile data. Download now or wait for Wi-Fi?`
    : sized.length > 0
      ? `These ${apps.length} updates are at least ${formatSize(total)} on mobile data. Download now or wait for Wi-Fi?`
      : `These ${apps.length} updates use mobile data. Download now or wait for Wi-Fi?`;
  return { title: 'Download all updates?', message, ...MOBILE_DATA_ASK };
}
