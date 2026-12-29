import React, { useMemo, useState } from 'react';
import { View } from 'react-native';
import { Button, Group, Header, Notice, Screen, Sheet, Text, space } from '@apps-hub/ui';
import HaloEngine, { type Settings, type Theme } from 'halo-engine';
import { MAX_THEMES, addReady, newTheme, whyNotShown } from './aodForm.ts';
import { Picture, PictureCell, PictureGrid, useRendered } from './FacePicker.tsx';
import { BackButton } from './Stepper.tsx';
import type { UpdateSettings } from './useSettings.ts';

function ReadyCell({ theme, onPress }: { theme: Theme; onPress: () => void }) {
  const uri = useRendered(() => HaloEngine.renderReadyTheme(theme.id, 240, 480), theme.id);
  return <PictureCell name={theme.name} uri={uri} role="button" hint="Shows it large" onPress={onPress} />;
}

/** At the shape of the screen itself, so nothing is cut or stretched. */
function LargePicture({ theme }: { theme: Theme }) {
  const uri = useRendered(() => HaloEngine.renderReadyTheme(theme.id, 432, 960), theme.id);
  return <Picture uri={uri} width={171} height={380} label={`${theme.name} on the always-on screen`} />;
}

export default function GalleryScreen({ settings, update, onBack, onOpenTheme }: { settings: Settings; update: UpdateSettings; onBack: () => void; onOpenTheme: (id: string) => void }) {
  const groups = useMemo(() => HaloEngine.readyThemes(), []);
  const [open, setOpen] = useState<Theme | null>(null);
  const full = settings.themes.length >= MAX_THEMES;
  const note = whyNotShown(settings.aod);

  const add = (theme: Theme, use: boolean) => {
    setOpen(null);
    update(addReady(theme, use));
    onBack();
  };
  const copyCurrent = () => {
    const base = settings.themes.find((t) => t.id === settings.aod.themeId) ?? settings.themes[0];
    const created = newTheme(settings.themes, base);
    if (!created) return;
    update({ themes: [...settings.themes, created] });
    onOpenTheme(created.id);
  };

  return (
    <Screen scroll>
      <BackButton onPress={onBack} />
      <Header title="Ready-made themes" subtitle="Tap one to see it large. Your own themes stay as they are." />
      {full && <Notice tone="warn">{`You have ${MAX_THEMES} themes, the most Halo keeps. Go back, delete one you don't use, then add a new one.`}</Notice>}
      <Button label="Start from the current one" variant="secondary" block disabled={full} accessibilityHint="Adds a copy of the theme in use and opens it" onPress={copyCurrent} />
      {groups.map((g) => (
        <Group key={g.name} title={g.name}>
          <PictureGrid>
            {g.themes.map((t) => (
              <ReadyCell key={t.id} theme={t} onPress={() => setOpen(t)} />
            ))}
          </PictureGrid>
        </Group>
      ))}
      <Sheet visible={open !== null} onClose={() => setOpen(null)} title={open?.name ?? ''} doneLabel="Close">
        {open && (
          <View style={{ alignItems: 'center', gap: space.md }}>
            <LargePicture theme={open} />
            {open.edge.on && <Text tone="muted">With moving edge lights, which use more battery. You can turn them off after adding it.</Text>}
            {note && <Text tone="muted">{note}</Text>}
            {full && <Text tone="muted">{`Halo keeps at most ${MAX_THEMES} themes. Delete one first.`}</Text>}
            <View style={{ flexDirection: 'row', gap: space.sm }}>
              <Button label="Add" variant="secondary" disabled={full} onPress={() => add(open, false)} />
              <Button label="Add and use" disabled={full} onPress={() => add(open, true)} />
            </View>
          </View>
        )}
      </Sheet>
    </Screen>
  );
}
