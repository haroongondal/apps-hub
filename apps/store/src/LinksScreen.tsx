import React, { useEffect, useMemo, useState } from 'react';
import { BackHandler, View } from 'react-native';
import { Button, Group, Header, Notice, Pill, Row, Screen, Text, space } from '@apps-hub/ui';
import StoreInstaller from 'store-installer';
import { ACTION_LINKS, APP_NAMES, SHARE_LINKS, SWITCH_NOTE, appName, installedApps, switchApps, viewLink, type Link } from './links-map.ts';
import { ANDROID_PACKAGES, androidPackageFor } from '@apps-hub/store-manifest';

function LinkRow({ link, installed, onOpen }: { link: Link; installed: Record<string, boolean>; onOpen: (id: string) => void }) {
  const v = viewLink(link, installed);
  return (
    <Row title={<Text variant="bodyStrong">{v.title}</Text>} subtitle={v.who}>
      {v.switchLines.map((l) => (
        <Text key={l} variant="meta">{l}</Text>
      ))}
      {v.missing.length > 0 && (
        <Text variant="meta" tone="warn">{`Not installed: ${v.missing.join(', ')}`}</Text>
      )}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        {switchApps(link, installed).map((id) => (
          <Button key={id} label={`Open ${appName(id)}`} size="sm" variant="secondary" onPress={() => onOpen(id)} accessibilityHint={`Opens ${appName(id)}, where the switch is`} />
        ))}
      </View>
    </Row>
  );
}

export function LinksScreen({ onBack }: { onBack: () => void }) {
  const installed = useMemo(() => installedApps((pkg) => StoreInstaller.getInstalledVersion(pkg) !== null), []);
  const [failed, setFailed] = useState<string | null>(null);
  const open = (id: string) => setFailed(StoreInstaller.openApp(androidPackageFor(id)!) ? null : appName(id));

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onBack();
      return true;
    });
    return () => sub.remove();
  }, [onBack]);

  const groups = SHARE_LINKS.filter((l) => l.switches.length > 0 && l.kind === 'share');
  const always = SHARE_LINKS.filter((l) => l.switches.length === 0);
  const back = <Button label="Back" variant="ghost" size="sm" onPress={onBack} />;

  return (
    <Screen scroll>
      <Header title="What your apps share" subtitle={SWITCH_NOTE} trailing={back} />
      {failed && <Notice tone="danger" title="Could not open">{`${failed} did not open. Open it from your home screen.`}</Notice>}
      <Group title="Your apps">
        <Row title="Installed on this phone">
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            {Object.keys(ANDROID_PACKAGES)
              .filter((id) => id !== 'notch' && APP_NAMES[id])
              .map((id) => (
                <Pill key={id} label={`${appName(id)}: ${installed[id] ? 'installed' : 'not installed'}`} tone={installed[id] ? 'ok' : 'neutral'} />
              ))}
          </View>
        </Row>
      </Group>
      <Group title="What apps can read from each other" footer="The switches of the app that shares must be on. A switch in an app that reads only changes what that app reads.">
        {groups.map((l) => (
          <LinkRow key={`${l.authority}/${l.path}/${l.readers.join(',')}`} link={l} installed={installed} onOpen={open} />
        ))}
      </Group>
      <Group title="What apps can open in each other" footer="Most of these open a screen in the other app, where nothing happens until you tap. One marked No screen only sends a signal.">
        {ACTION_LINKS.map((l) => (
          <LinkRow key={l.key} link={l} installed={installed} onOpen={open} />
        ))}
      </Group>
      <Group title="Setup checks" footer="Each app says whether it is set up, where its AI comes from and when it last ran. Your other apps can ask too. No personal data.">
        {always.map((l) => (
          <Row key={l.provider} title={appName(l.provider)} subtitle={installed[l.provider] ? 'Installed' : 'Not installed'} />
        ))}
      </Group>
      <Notice title="Why a link may do nothing">
        Check the switches listed under it. Both apps must be installed from the Store, so they are signed the same way.
      </Notice>
    </Screen>
  );
}
