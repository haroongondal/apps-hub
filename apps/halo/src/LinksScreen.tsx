import React, { useEffect, useState } from 'react';
import { Button, Group, Header, Notice, Row, Screen } from '@apps-hub/ui';
import HaloEngine, { type LinkStatus, type Settings } from 'halo-engine';
import { groupLines, SOURCES, type GROUP_SOURCES } from './linkLines.ts';
import { BackButton, SwitchRow } from './Stepper.tsx';
import type { UpdateSettings } from './useSettings.ts';

const POLL_MS = 5_000;

/** A1: Halo's own last read, refreshed while this screen is open. Counts and a time only; it reads nothing new itself. */
function useLinkStatus(settings: Settings): LinkStatus {
  const [status, setStatus] = useState<LinkStatus>(() => HaloEngine.linkStatus());
  useEffect(() => {
    setStatus(HaloEngine.linkStatus());
    const t = setInterval(() => setStatus(HaloEngine.linkStatus()), POLL_MS);
    return () => clearInterval(t);
  }, [settings.links]);
  return status;
}

/** Under each group: one line per source the switches on read, and Open <app> when nothing arrives. */
function StatusRows({ status, group, onMissing }: { status: LinkStatus; group: keyof typeof GROUP_SOURCES; onMissing: (name: string) => void }) {
  return (
    <>
      {groupLines(status, group).map((l) => (
        <Row
          key={l.id}
          title={SOURCES[l.id].name}
          subtitle={l.text}
          trailing={
            l.open && l.openLabel ? (
              <Button
                label={l.openLabel}
                variant="secondary"
                size="sm"
                onPress={() => {
                  if (!HaloEngine.openSibling(l.open!)) onMissing(SOURCES[l.id].name);
                }}
                accessibilityHint={`Opens ${SOURCES[l.id].name}, where you can change this`}
              />
            ) : undefined
          }
        />
      ))}
    </>
  );
}

export default function LinksScreen({ settings, update, onBack }: { settings: Settings; update: UpdateSettings; onBack: () => void }) {
  const l = settings.links;
  const set = (patch: Partial<Settings['links']>) => update({ links: patch });
  const needsScreen = !settings.aod.enabled && (l.waitingAod || l.briefing);
  const status = useLinkStatus(settings);
  const [missing, setMissing] = useState<string | null>(null);

  return (
    <Screen scroll>
      <BackButton onPress={onBack} />
      <Header title="Your other apps" subtitle="Halo reads from TunnelWall, HomeNet, Inflow and Deputy only while a switch here is on. Nothing leaves your phone." />
      {missing !== null && (
        <Notice tone="warn" title={`${missing} is not installed`}>
          {`Install ${missing} from your Store, then come back here.`}
        </Notice>
      )}
      {needsScreen && (
        <Notice tone="warn" title="The always-on screen is off">
          Turn it on in the Screen tab to see these rows.
        </Notice>
      )}
      <Group title="Safety" footer="TunnelWall's Shields switch must be on too.">
        <SwitchRow
          title="Red pulse when a network may not be safe"
          subtitle="The edge pulses red while TunnelWall sees a network you do not trust, or HomeNet finds a new device on your Wi-Fi."
          value={l.shieldPulse}
          onChange={(shieldPulse) => set({ shieldPulse })}
        />
        <StatusRows status={status} group="safety" onMissing={setMissing} />
      </Group>
      <Group title="Waiting" footer="Waiting means suggestions in Inflow, and requests and drafts in Deputy.">
        <SwitchRow
          title="Pulse while something waits"
          subtitle="A slow amber pulse every 10 minutes. Quiet hours from Alerts apply."
          value={l.waitingPulse}
          onChange={(waitingPulse) => set({ waitingPulse })}
        />
        <SwitchRow
          title="Waiting on the always-on screen"
          subtitle="Shows how many things wait. Titles show only in the preview in Halo and on the open Notch card while the phone is unlocked, never on the locked screen."
          value={l.waitingAod}
          onChange={(waitingAod) => set({ waitingAod })}
        />
        <SwitchRow
          title="Waiting bubble"
          subtitle="A small bubble with the count over other apps. Tap it to open the app, drag it to move it."
          value={l.bubble}
          onChange={(bubble) => set({ bubble })}
        />
        <StatusRows status={status} group="waiting" onMissing={setMissing} />
      </Group>
      <Group title="Briefing" footer="Anyone who picks up your phone can read the always-on screen.">
        <SwitchRow
          title="Briefing on the always-on screen"
          subtitle="Shows that your briefing is ready. The lines themselves show only in the preview in Halo and on the open Notch card while the phone is unlocked. Medicine and steps stay hidden."
          value={l.briefing}
          onChange={(briefing) => set({ briefing })}
        />
        <StatusRows status={status} group="briefing" onMissing={setMissing} />
        {l.briefing && (
          <SwitchRow
            title="Show private briefing lines in the preview"
            subtitle="The preview in Halo also shows medicine and steps, and how many people are home (never their names). The always-on screen never shows them. Nor does the Notch card."
            value={l.briefingPrivate}
            onChange={(briefingPrivate) => set({ briefingPrivate })}
          />
        )}
      </Group>
    </Screen>
  );
}
