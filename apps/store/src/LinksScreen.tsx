import React, { useEffect, useMemo } from 'react';
import { BackHandler, View } from 'react-native';
import { Button, Group, Header, Notice, Pill, Row, Screen, Text, space } from '@apps-hub/ui';
import StoreInstaller from 'store-installer';
import { ACTION_LINKS, APP_NAMES, SHARE_LINKS, SWITCH_NOTE, appName, installedApps, viewLink, type Link } from './links-map.ts';
import { ANDROID_PACKAGES } from '@apps-hub/store-manifest';

function LinkRow({ link, installed }: { link: Link; installed: Record<string, boolean> }) {
  const v = viewLink(link, installed);
  const name = link.kind === 'share' ? link.path.replace(/_/g, ' ') : link.name;
  return (
    <Row title={<Text variant="bodyStrong">{name}</Text>} subtitle={v.title}>
      <Text variant="meta" tone="muted">{v.who}</Text>
      {v.switchLines.map((l) => (
        <Text key={l} variant="meta">{l}</Text>
      ))}
      {v.missing.length > 0 && (
        <Text variant="meta" tone="warn">{`Not installed: ${v.missing.join(', ')}`}</Text>
      )}
    </Row>
  );
}

export function LinksScreen({ onBack }: { onBack: () => void }) {
  const installed = useMemo(() => installedApps((pkg) => StoreInstaller.getInstalledVersion(pkg) !== null), []);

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
      <Group title="Shares you turn on" footer="Each share needs the switch in the app that holds it, and where listed, the switch in the app that reads it. All are off by default.">
        {groups.map((l) => (
          <LinkRow key={`${l.authority}/${l.path}/${l.readers.join(',')}`} link={l} installed={installed} />
        ))}
      </Group>
      <Group title="Actions" footer="Actions only open a screen in the other app. Nothing starts without your tap.">
        {ACTION_LINKS.map((l) => (
          <LinkRow key={l.key} link={l} installed={installed} />
        ))}
      </Group>
      <Group title="Health rows" footer="Every app tells Store whether it is set up. No personal data.">
        {always.map((l) => (
          <Row key={l.provider} title={appName(l.provider)} subtitle={installed[l.provider] ? 'Installed' : 'Not installed'} />
        ))}
      </Group>
      <Notice title="Why a link may do nothing">
        Both switches must be on, both apps must be installed from the Store, and the app that reads must be signed with the same key.
      </Notice>
    </Screen>
  );
}
