import React, { useMemo } from 'react';
import { Alert, Linking, ScrollView, Text as RNText, useWindowDimensions, View } from 'react-native';

import { Text } from './components.tsx';
import { addressToOpen, columnWidths, linkLabel, parseMarkdown, readsRightToLeft, rowLabel, textOfSpans, type Block, type Span, type TableBlock } from './markdown.ts';
import { lineHeightFor } from './script.ts';
import { useTheme } from './theme.tsx';
import { fonts, radius, space, type, type TypeVariant } from './tokens.ts';

export interface MarkdownProps {
  text: string;
  /**
   * The only addresses a tap may open, after it has shown the whole address and asked. Give those that stood word for word in what the AI was
   * given. Every other link, and every link without this list, is plain text with its address.
   */
  openable?: readonly string[];
  selectable?: boolean;
}

function askToOpen(url: string) {
  Alert.alert('Open this link?', url, [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Open', onPress: () => void Linking.openURL(url).catch(() => Alert.alert('Could not open the link', 'No app on this phone could open it. Copy the address and try it in a browser.')) },
  ]);
}

function Spans({ spans, variant = 'body', header, openable, selectable }: { spans: Span[]; variant?: TypeVariant; header?: boolean } & Pick<MarkdownProps, 'openable' | 'selectable'>) {
  const { c } = useTheme();
  const t = type[variant];
  return (
    <Text
      variant={variant}
      selectable={selectable}
      accessibilityRole={header ? 'header' : undefined}
      // The words sit in nested parts, which Text does not look into, so the taller line for Urdu and Arabic is set here.
      style={{ lineHeight: lineHeightFor(textOfSpans(spans), t.size, t.lineHeight) }}
    >
      {spans.map((s, i) => {
        const link = addressToOpen(s, openable);
        if (!s.bold && !s.code && !link) return linkLabel(s);
        return (
          <RNText
            key={i}
            onPress={link ? () => askToOpen(link) : undefined}
            accessibilityRole={link ? 'link' : undefined}
            style={[
              s.bold ? { fontFamily: fonts.semibold } : null,
              s.code ? { fontFamily: s.bold ? fonts.monoSemibold : fonts.mono, backgroundColor: c.raised } : null,
              link ? { color: c.accent, textDecorationLine: 'underline' } : null,
            ]}
          >
            {linkLabel(s)}
          </RNText>
        );
      })}
    </Text>
  );
}

function Table({ table, ...rest }: { table: TableBlock } & Pick<MarkdownProps, 'openable' | 'selectable'>) {
  const { c } = useTheme();
  const { fontScale } = useWindowDimensions();
  const widths = columnWidths(table).map((w) => w * Math.max(1, fontScale));
  const row = (cells: Span[][], variant: TypeVariant) =>
    cells.map((cell, i) => (
      <View key={i} style={{ width: widths[i], padding: space.sm }}>
        <Spans spans={cell} variant={variant} {...rest} />
      </View>
    ));
  const line = { flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: c.line } as const;
  return (
    <ScrollView horizontal>
      <View style={{ direction: readsRightToLeft(table.head.flat()) ? 'rtl' : 'ltr' }}>
        <View style={line}>{row(table.head, 'bodyStrong')}</View>
        {table.rows.map((cells, i) => (
          // Read as one line with each value's heading, unless the row holds a link to tap.
          <View key={i} accessible={!cells.flat().some((s) => addressToOpen(s, rest.openable))} accessibilityLabel={rowLabel(table, i)} style={line}>
            {row(cells, 'body')}
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

function BlockView({ block, ...rest }: { block: Block } & Pick<MarkdownProps, 'openable' | 'selectable'>) {
  const { c } = useTheme();
  switch (block.kind) {
    case 'heading':
      return <Spans spans={block.spans} variant={block.level < 3 ? 'heading' : 'bodyStrong'} header {...rest} />;
    case 'text':
      return <Spans spans={block.spans} {...rest} />;
    case 'item':
      return (
        <View style={{ flexDirection: 'row', gap: space.sm, paddingStart: Math.min(block.depth, 3) * space.lg, direction: readsRightToLeft(block.spans) ? 'rtl' : 'ltr' }}>
          <Text>{block.marker}</Text>
          <View style={{ flex: 1 }}>
            <Spans spans={block.spans} {...rest} />
          </View>
        </View>
      );
    case 'code':
      return (
        <ScrollView horizontal style={{ backgroundColor: c.raised, borderRadius: radius.control }} contentContainerStyle={{ padding: space.md }}>
          <Text variant="data" selectable={rest.selectable}>
            {block.text}
          </Text>
        </ScrollView>
      );
    case 'rule':
      return <View style={{ height: 1, backgroundColor: c.line }} />;
    case 'table':
      return <Table table={block} {...rest} />;
  }
}

/** An AI answer drawn from its markdown. Pictures are never loaded: they read as links. */
export function Markdown({ text, openable, selectable = true }: MarkdownProps) {
  const blocks = useMemo(() => parseMarkdown(text), [text]);
  return (
    <View style={{ gap: space.sm }}>
      {blocks.map((block, i) => (
        <BlockView key={i} block={block} openable={openable} selectable={selectable} />
      ))}
    </View>
  );
}
