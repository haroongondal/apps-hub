/** Settings pages of a second router or access point, by the address the owner typed. Opened in the browser; HomeNet never sees the login. */
import React, { useEffect, useState } from 'react';
import { Linking, View } from 'react-native';
import { Button, Field, Group, Notice, Row, space } from '@apps-hub/ui';
import { addOtherRouter, parseOtherRouters } from '@apps-hub/core';

import { useNetworkScan } from '../scan/ScanProvider';

const KEY = 'otherRouters';

export function OtherRouters({ gatewayIp }: { gatewayIp: string | null }) {
  const { store } = useNetworkScan();
  const [list, setList] = useState<string[] | null>(null);
  const [typed, setTyped] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  useEffect(() => {
    if (store === null) return;
    let cancelled = false;
    store.getSetting(KEY).then(
      (raw) => {
        if (!cancelled) setList(parseOtherRouters(raw));
      },
      () => {
        if (!cancelled) setFailed("Your saved addresses didn't load. Close HomeNet and open it again.");
      },
    );
    return () => {
      cancelled = true;
    };
  }, [store]);

  const save = async (next: string[]): Promise<boolean> => {
    if (store === null) return false;
    try {
      await store.setSetting(KEY, JSON.stringify(next));
      setList(next);
      setFailed(null);
      return true;
    } catch {
      setFailed("The list wasn't saved. Try again.");
      return false;
    }
  };

  const add = async (): Promise<void> => {
    if (list === null) return;
    const next = addOtherRouter(list, typed, gatewayIp);
    if ('error' in next) {
      setError(next.error);
      return;
    }
    if (await save(next)) setTyped('');
  };

  return (
    <View style={{ gap: space.md }}>
      <Group title="Other routers" footer="For a second router or access point. Its settings page opens in your browser, and you sign in there.">
        {(list ?? []).map((ip) => (
          <Row
            key={ip}
            title={ip}
            trailing={
              <View style={{ flexDirection: 'row', gap: space.sm }}>
                <Button
                  label="Settings"
                  variant="secondary"
                  size="sm"
                  onPress={() => void Linking.openURL(`http://${ip}/`).catch(() => setFailed("Your browser didn't open. Try again."))}
                  accessibilityHint={`Opens the settings page of ${ip} in your browser`}
                />
                <Button label="Remove" variant="secondary" size="sm" accessibilityHint={`Takes ${ip} off this list`} onPress={() => void save((list ?? []).filter((other) => other !== ip))} />
              </View>
            }
          />
        ))}
        <Row
          title={
            <View style={{ gap: space.md }}>
              <Field
                label="Address"
                placeholder="192.168.1.2"
                value={typed}
                error={error ?? undefined}
                onChangeText={(text) => {
                  setTyped(text);
                  setError(null);
                }}
                keyboardType="url"
                autoCapitalize="none"
                autoCorrect={false}
                maxLength={32}
                onSubmitEditing={() => void add()}
              />
              <Button label="Add" variant="secondary" size="sm" disabled={list === null || typed.trim() === ''} onPress={() => void add()} />
            </View>
          }
        />
      </Group>
      {failed !== null ? <Notice tone="danger">{failed}</Notice> : null}
    </View>
  );
}
