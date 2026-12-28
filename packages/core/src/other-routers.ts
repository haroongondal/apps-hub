// Settings pages of the other boxes on the home network, such as a second router used as an access point. The owner
// types the address: nothing such a box answers tells HomeNet it is a router.
import { isPrivateIpv4 } from './device-names.ts';

export const MAX_OTHER_ROUTERS = 8;

export function parseOtherRouters(raw: string | null): string[] {
  if (raw === null) return [];
  try {
    const v: unknown = JSON.parse(raw);
    if (!Array.isArray(v)) return [];
    return [...new Set(v.filter((ip): ip is string => typeof ip === 'string' && isPrivateIpv4(ip)))].slice(0, MAX_OTHER_ROUTERS);
  } catch {
    return [];
  }
}

/** The list with the typed address added, or what is wrong with it. */
export function addOtherRouter(list: readonly string[], typed: string, gatewayIp: string | null): string[] | { error: string } {
  const ip = typed.trim().replace(/^http:\/\//i, '').replace(/\/$/, '');
  if (!isPrivateIpv4(ip)) return { error: 'Enter a home network address, such as 192.168.1.2.' };
  if (ip === gatewayIp) return { error: 'That is your main router. Its Settings button is above.' };
  if (list.includes(ip)) return { error: 'This address is already in the list.' };
  if (list.length >= MAX_OTHER_ROUTERS) return { error: `You can save ${MAX_OTHER_ROUTERS} addresses. Remove one first.` };
  return [...list, ip];
}
