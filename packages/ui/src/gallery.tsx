import React, { useState } from 'react';
import { View } from 'react-native';

import { Field, Group, Notice, Row, Screen, Segmented, Text } from './components.tsx';
import { space } from './tokens.ts';
import { UndoBar } from './undo-bar.tsx';

// Manual check screen for right-to-left and Arabic-script text. Not exported from index.ts and not shipped:
// an app that has a dev gallery can import it from '@apps-hub/ui/src/gallery.tsx'. Check it on the phone with the
// system language set to English and again to Urdu or Arabic: rows must mirror, nothing may clip, and Field
// must align Urdu to the right while English stays on the left.
export const GALLERY_LINES = [
  { id: 'en', label: 'English', text: 'Backup finished. 12 items kept.' },
  { id: 'roman', label: 'Roman Urdu', text: 'Backup mukammal hua. 12 cheezein mehfooz hain.' },
  { id: 'ur', label: 'Urdu', text: 'بیک اپ مکمل ہو گیا۔ ۱۲ چیزیں محفوظ ہیں۔' },
  { id: 'ar', label: 'Arabic', text: 'اكتمل النسخ الاحتياطي. تم حفظ 12 عنصرًا.' },
  { id: 'mixed', label: 'Mixed', text: 'Open فائل report.pdf from کلپ بورڈ' },
] as const;

export function UiGallery() {
  const [seg, setSeg] = useState<string>('en');
  const [typed, setTyped] = useState('');
  return (
    <Screen scroll>
      <View style={{ gap: space.xl, padding: space.lg }}>
        <Group title="Rows" footer="Each title and subtitle shows the same line in a different script.">
          {GALLERY_LINES.map((l) => (
            <Row key={l.id} title={l.text} subtitle={l.label} trailing={<Text tone="muted">›</Text>} onPress={() => {}} />
          ))}
        </Group>
        {GALLERY_LINES.map((l) => (
          <Notice key={l.id} tone={l.id === 'ur' || l.id === 'ar' ? 'warn' : 'neutral'} title={l.label}>
            {l.text}
          </Notice>
        ))}
        <Field label="Type Urdu, Arabic or English" value={typed} onChangeText={setTyped} placeholder="یہاں لکھیں" hint="Text should align to its own side." />
        <Segmented
          accessibilityLabel="Script"
          value={seg}
          onChange={setSeg}
          options={[
            { key: 'en', label: 'English' },
            { key: 'ur', label: 'اردو' },
            { key: 'ar', label: 'العربية' },
            { key: 'roman', label: 'Roman Urdu' },
          ]}
        />
        <UndoBar message="حذف کر دیا گیا۔ Deleted." undoLabel="Undo" onUndo={() => {}} />
      </View>
    </Screen>
  );
}
