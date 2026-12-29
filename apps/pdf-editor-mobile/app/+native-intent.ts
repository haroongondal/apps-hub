import { followLink } from '../src/library/leave';

/** expo-router's own hook: every link that reaches a running Nexus passes here. The link that starts Nexus finds nothing open yet. */
export function redirectSystemPath({ path, initial }: { path: string; initial: boolean }): string | Promise<string> {
  return initial ? path : followLink(path);
}
