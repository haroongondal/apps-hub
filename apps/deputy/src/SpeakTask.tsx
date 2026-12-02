import React, { useState } from 'react';
import { Pressable, View } from 'react-native';
import { Segmented, Text, space, useTheme } from '@apps-hub/ui';
import DeputyAgent from 'deputy-agent';
import { SPEECH_LANGUAGES, speechLanguageId, type SpeechLanguageId } from './speechLanguage';

const LANGUAGE_OPTIONS = SPEECH_LANGUAGES.map((l) => ({ key: l.id, label: l.label }));

/**
 * The mic and its language chip (English, اردو, عربي, sent as EXTRA_LANGUAGE). Any installed app can answer the speech request,
 * so what it heard only fills the task box and waits there for the owner's Run or Start tap.
 */
export function SpeakTask({ onHeard, disabled, button = 'Run' }: { onHeard: (text: string) => void; disabled: boolean; button?: string }) {
  const [listening, setListening] = useState(false);
  const [speechError, setSpeechError] = useState<string | null>(null);
  const [language, setLanguage] = useState<SpeechLanguageId>(() => speechLanguageId(DeputyAgent.getSpeechLanguage()));

  const pickLanguage = (id: SpeechLanguageId) => {
    DeputyAgent.setSpeechLanguage(id);
    setLanguage(id);
    setSpeechError(null);
  };

  const speak = async () => {
    setListening(true);
    setSpeechError(null);
    try {
      const heard = await DeputyAgent.listen('What should Deputy do?');
      if (heard?.trim()) onHeard(heard);
    } catch (e) {
      setSpeechError(e instanceof Error ? e.message : String(e));
    } finally {
      setListening(false);
    }
  };

  return (
    <>
      <MicButton onPress={speak} listening={listening} disabled={disabled} error={speechError} button={button} />
      <Segmented options={LANGUAGE_OPTIONS} value={language} onChange={pickLanguage} accessibilityLabel="Language to listen in" />
    </>
  );
}

const MIC = 112;

function MicButton({ onPress, listening, disabled, error, button }: { onPress: () => void; listening: boolean; disabled: boolean; error: string | null; button: string }) {
  const { c } = useTheme();
  const off = disabled || listening;
  return (
    <View style={{ alignItems: 'center', gap: space.sm, paddingVertical: space.md }}>
      <Pressable
        onPress={onPress}
        disabled={off}
        accessibilityRole="button"
        accessibilityLabel="Speak a task"
        accessibilityHint="Deputy puts what you say in the task box for you to check and run"
        accessibilityState={{ disabled: off, busy: listening }}
        style={({ pressed }) => ({
          width: MIC,
          height: MIC,
          borderRadius: MIC / 2,
          backgroundColor: c.accent,
          alignItems: 'center',
          justifyContent: 'center',
          opacity: off ? 0.5 : pressed ? 0.8 : 1,
          transform: [{ scale: pressed && !off ? 0.96 : 1 }],
        })}
      >
        {/* Drawn from Views: the app has no icon set, and emoji icons are off-limits. */}
        <View style={{ alignItems: 'center' }}>
          <View style={{ width: 20, height: 32, borderRadius: 10, backgroundColor: c.onAccent }} />
          <View style={{ width: 32, height: 16, marginTop: -8, borderWidth: 3, borderTopWidth: 0, borderColor: c.onAccent, borderBottomLeftRadius: 16, borderBottomRightRadius: 16 }} />
          <View style={{ width: 3, height: 6, backgroundColor: c.onAccent }} />
          <View style={{ width: 16, height: 3, borderRadius: 1.5, backgroundColor: c.onAccent }} />
        </View>
      </Pressable>
      <Text tone={error ? 'danger' : 'muted'} align="center">
        {error ?? (listening ? 'Listening…' : `Tap and say the task, then check it and tap ${button}.`)}
      </Text>
    </View>
  );
}
