// The only way the baseline talks to the phone. It runs a fixed list of read-only commands and refuses everything else,
// so the script can never install, uninstall, clear data or change a setting (the two writes it makes are a force-stop and a stats reset).

import { spawnSync } from 'node:child_process';

const SHELL_ALLOWED: RegExp[] = [
  /^pm list packages -U [\w.]+$/,
  /^cmd package resolve-activity --brief -c android\.intent\.category\.LAUNCHER [\w.]+$/,
  /^am force-stop [\w.]+$/,
  /^am start -W -n [\w.]+\/[\w.$]+$/,
  /^dumpsys batterystats( --charged| --reset)?$/,
  /^dumpsys gfxinfo [\w.]+( reset)?$/,
  /^dumpsys battery$/,
  /^getprop ro\.serialno$/,
];

export const isAllowedShell = (command: string): boolean => SHELL_ALLOWED.some((re) => re.test(command));

export type Runner = (args: string[]) => string;

export function realRunner(args: string[]): string {
  const r = spawnSync('adb', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.error) throw new Error(`Could not run adb: ${r.error.message}. Is it on your PATH?`);
  return r.stdout + (r.status === 0 ? '' : r.stderr);
}

/** `adb -s <serial> shell <command>`, only when the command is on the list. */
export function shell(serial: string, command: string, run: Runner = realRunner): string {
  if (!isAllowedShell(command)) throw new Error(`The baseline never runs "${command}".`);
  return run(['-s', serial, 'shell', command]);
}
