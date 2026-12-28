import React, { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import { Text, radius, space, useTheme } from '@apps-hub/ui';
import HaloEngine, { type PatternInfo } from 'halo-engine';
import { Picture } from './FacePicker.tsx';

const WIDTH = 240;
const HEIGHT = 320;

/** Pictures by style id, drawn one after another so only one is in memory at a time. They change with the colours, not with the choice. */
export function useStylePictures(order: readonly string[], palette: string[]): Record<string, string> {
  const [uris, setUris] = useState<Record<string, string>>({});
  useEffect(() => {
    let current = true;
    (async () => {
      for (const id of order) {
        // A style that cannot be drawn keeps its empty frame and its name.
        const uri = await HaloEngine.renderStyle(id, palette, WIDTH, HEIGHT).catch(() => null);
        if (!current) return;
        if (uri) setUris((u) => ({ ...u, [id]: uri }));
      }
    })();
    return () => {
      current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [palette.join()]);
  return uris;
}

function StyleCell({ style, uri, selected, onPress }: { style: PatternInfo; uri: string | null; selected: boolean; onPress: () => void }) {
  const { c } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      accessibilityLabel={style.name}
      // Three to a row: 31% plus the two gaps was wider than the card, so the third wrapped. The cells grow to fill the row.
      style={{ width: '29%', flexGrow: 1, gap: space.xs }}
    >
      <View style={{ borderRadius: radius.control + 2, borderWidth: 2, borderColor: selected ? c.accent : 'transparent', padding: 2 }}>
        <Picture uri={uri} width="100%" ratio={WIDTH / HEIGHT} label={`${style.name} lights`} />
      </View>
      <Text variant="meta" align="center" style={{ color: selected ? c.text : c.muted }}>
        {selected ? `${style.name}, in use` : style.name}
      </Text>
    </Pressable>
  );
}

export function StylePicker({ title, styles, uris, value, onChange }: { title: string; styles: readonly PatternInfo[]; uris: Record<string, string>; value: string; onChange: (id: string) => void }) {
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={title} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md, padding: space.md }}>
      {styles.map((s) => (
        <StyleCell key={s.id} style={s} uri={uris[s.id] ?? null} selected={s.id === value} onPress={() => onChange(s.id)} />
      ))}
    </View>
  );
}
