import React, { Children, useEffect, useState } from 'react';
import { Image, Pressable, View } from 'react-native';
import { Text, radius, space, useTheme } from '@apps-hub/ui';
import HaloEngine, { type FaceInfo, type FaceOptions, type Theme } from 'halo-engine';

const SETTLE_MS = 300;

/** A rendered image URI for `key`; it waits for typing to settle, keeps the last picture while the next one draws, and stays empty if drawing fails. */
export function useRendered(load: () => Promise<string>, key: string): string | null {
  const [uri, setUri] = useState<string | null>(null);
  useEffect(() => {
    let current = true;
    const timer = setTimeout(() => {
      load()
        .then((u) => current && setUri(u))
        .catch(() => undefined);
    }, SETTLE_MS);
    return () => {
      current = false;
      clearTimeout(timer);
    };
    // `key` stands for everything `load` reads.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return uri;
}

export function Picture({ uri, width, height, ratio = 0.5, label }: { uri: string | null; width: number | '100%'; height?: number; ratio?: number; label: string }) {
  const { c } = useTheme();
  return (
    <View style={{ width, height, aspectRatio: height ? undefined : ratio, borderRadius: radius.control, overflow: 'hidden', backgroundColor: c.raised, borderWidth: 1, borderColor: c.line }}>
      {uri && <Image source={{ uri }} accessibilityLabel={label} resizeMode="cover" style={{ width: '100%', height: '100%' }} />}
    </View>
  );
}

/** The theme as the always-on screen shows it: face, photo and dim. `photoVersion` changes when the photo file is replaced (the theme JSON stays the same then). */
export function ThemePicture({ theme, width, photoVersion = 0 }: { theme: Theme; width: number; photoVersion?: number }) {
  const uri = useRendered(() => HaloEngine.renderFacePreview(theme.id, 240, 480), `${photoVersion}${JSON.stringify(theme)}`);
  return <Picture uri={uri} width={width} height={width * 2} label={`${theme.name} preview`} />;
}

const GRID_GAP = space.md;
// Three to a row: 31% plus the two gaps was wider than the card, so the third wrapped. The cells grow to fill the row.
const CELL = { width: '29%', flexGrow: 1, maxWidth: '33%', gap: space.xs } as const;

/** A drawn picture with its name, three to a row in a PictureGrid. A choice (radio) shows which one is selected; a button only opens something. */
export function PictureCell({ name, uri, role, selected = false, hint, onPress }: { name: string; uri: string | null; role: 'radio' | 'button'; selected?: boolean; hint?: string; onPress: () => void }) {
  const { c } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole={role}
      accessibilityState={role === 'radio' ? { checked: selected } : undefined}
      accessibilityLabel={selected ? `${name}, selected` : name}
      accessibilityHint={hint}
      style={CELL}
    >
      <View style={{ borderRadius: radius.control + 2, borderWidth: 2, borderColor: selected ? c.accent : 'transparent', padding: 2 }}>
        <Picture uri={uri} width="100%" label={`${name} picture`} />
      </View>
      <Text variant="meta" align="center" style={{ color: selected ? c.text : c.muted }}>
        {name}
      </Text>
    </Pressable>
  );
}

export const PictureGrid = ({ children }: { children: React.ReactNode }) => (
  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: GRID_GAP, padding: space.md }}>
    {children}
    {/* Empty places, or one or two pictures in the last row would each grow wider than those above. */}
    {Array.from({ length: (3 - (Children.count(children) % 3)) % 3 }, (_, i) => <View key={i} style={CELL} />)}
  </View>
);

function FaceCell({ face, options, palette, selected, onPress }: { face: FaceInfo; options: FaceOptions; palette: string[]; selected: boolean; onPress: () => void }) {
  const uri = useRendered(() => HaloEngine.renderFaceThumb(face.id, options, palette, 240, 480), `${face.id}${JSON.stringify(options)}${palette.join()}`);
  return <PictureCell name={face.name} uri={uri} role="radio" selected={selected} onPress={onPress} />;
}

export function FacePicker({ faces, value, options, palette, onChange }: { faces: readonly FaceInfo[]; value: string; options: FaceOptions; palette: string[]; onChange: (id: string) => void }) {
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel="Face">
      <PictureGrid>
        {faces.map((f) => (
          <FaceCell key={f.id} face={f} options={options} palette={palette} selected={f.id === value} onPress={() => onChange(f.id)} />
        ))}
      </PictureGrid>
    </View>
  );
}
