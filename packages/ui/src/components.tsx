import React, { Children, Fragment, isValidElement, useEffect, useRef, useState, type ReactNode, type Ref } from 'react';
import {
  AccessibilityInfo,
  ActivityIndicator,
  Alert,
  Animated,
  I18nManager,
  Keyboard,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StatusBar,
  Switch as RNSwitch,
  Text as RNText,
  TextInput,
  View,
  type AccessibilityState,
  type KeyboardMetrics,
  type LayoutChangeEvent,
  type ScrollViewProps,
  type StyleProp,
  type TextInputProps,
  type TextProps as RNTextProps,
  type TextStyle,
  type ViewStyle,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { fieldAccessibilityHint, hasControl, maxFontScaleFor, slopFor, stacksTrailing } from './a11y.ts';
import { keyboardLift } from './keyboard.ts';
import { hasArabicScript, lineHeightFor, textOfChildren } from './script.ts';
import { useTheme } from './theme.tsx';
import { fonts, radius, space, switchColors, touch, type, type Palette, type Tone, type TypeVariant } from './tokens.ts';

type TextTone = 'text' | 'muted' | 'faint' | 'accent' | 'onAccent' | 'ok' | 'warn' | 'danger';

export interface TextProps extends RNTextProps {
  variant?: TypeVariant;
  tone?: TextTone;
  align?: TextStyle['textAlign'];
}

export function Text({ variant = 'body', tone = 'text', align, style, ...rest }: TextProps) {
  const { c } = useTheme();
  const t = type[variant];
  // Arabic-script text (Urdu, Arabic) gets a taller line so Nastaliq and Naskh marks are not clipped.
  const lineHeight = lineHeightFor(textOfChildren(rest.children), t.size, t.lineHeight);
  return (
    <RNText
      maxFontSizeMultiplier={maxFontScaleFor(variant)}
      {...rest}
      style={[
        { fontFamily: fonts[t.font], fontSize: t.size, lineHeight, letterSpacing: t.letterSpacing, color: c[tone], textAlign: align },
        variant === 'readout' || variant === 'data' ? { fontVariant: ['tabular-nums'] } : null,
        style,
      ]}
    />
  );
}

/** `fg` is the tone's colour for fills, icons and text on bg or surface; `text` is for text drawn on the tint `bg`. */
export function toneColors(c: Palette, tone: Tone): { fg: string; bg: string; text: string } {
  switch (tone) {
    case 'accent':
      return { fg: c.accent, bg: c.accentSoft, text: c.accentOnSoft };
    case 'ok':
      return { fg: c.ok, bg: c.okSoft, text: c.ok };
    case 'warn':
      return { fg: c.warn, bg: c.warnSoft, text: c.warn };
    case 'danger':
      return { fg: c.danger, bg: c.dangerSoft, text: c.danger };
    default:
      return { fg: c.muted, bg: c.raised, text: c.muted };
  }
}

/**
 * Reads `message` out on iOS when it appears or changes. Android reads the same text through the view's
 * `accessibilityLiveRegion`; iOS has no live regions, so an error or a toast would otherwise stay silent.
 */
export function useAnnounce(message: string | null | undefined) {
  useEffect(() => {
    if (Platform.OS === 'ios' && message) AccessibilityInfo.announceForAccessibility(message);
  }, [message]);
}

/** Where the keyboard is while it is open, else null. */
function useKeyboard(active = true): KeyboardMetrics | null {
  const [keyboard, setKeyboard] = useState<KeyboardMetrics | null>(null);
  useEffect(() => {
    if (!active) return;
    const ios = Platform.OS === 'ios';
    const show = Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', (e) => {
      Keyboard.scheduleLayoutAnimation(e); // iOS: moves along with the keyboard
      setKeyboard(e.endCoordinates);
    });
    const hide = Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', (e) => {
      Keyboard.scheduleLayoutAnimation(e);
      setKeyboard(null);
    });
    return () => {
      show.remove();
      hide.remove();
      setKeyboard(null);
    };
  }, [active]);
  return keyboard;
}

export interface ScreenProps extends Pick<ScrollViewProps, 'onScroll' | 'onContentSizeChange'> {
  children: ReactNode;
  scroll?: boolean;
  refreshing?: boolean;
  onRefresh?: () => void;
  style?: StyleProp<ViewStyle>;
  scrollRef?: Ref<ScrollView>;
}

/** Ends at the top of the keyboard while it is open, so a bar at the bottom and the field being typed in stay in view. */
export function Screen({ children, scroll, refreshing, onRefresh, style, scrollRef, onScroll, onContentSizeChange }: ScreenProps) {
  const { c, scheme } = useTheme();
  const insets = useSafeAreaInsets();
  // Edge-to-edge Android doesn't shrink the window for the keyboard, whatever adjustResize says. Not React Native's KeyboardAvoidingView:
  // when the keyboard closes on Android it leaves a gap as high as the system bars on a screen without a tab bar.
  const keyboard = useKeyboard();
  const [bottom, setBottom] = useState(0);
  const onLayout = ({ nativeEvent: { layout } }: LayoutChangeEvent) => setBottom(layout.y + layout.height);
  const paddingBottom = keyboardLift(bottom, keyboard?.screenY);
  const bar = <StatusBar barStyle={scheme === 'dark' ? 'light-content' : 'dark-content'} backgroundColor="transparent" translucent />;
  if (scroll) {
    return (
      <View onLayout={onLayout} style={{ flex: 1, backgroundColor: c.bg, paddingBottom }}>
        {bar}
        <ScrollView
          ref={scrollRef}
          onScroll={onScroll}
          onContentSizeChange={onContentSizeChange}
          keyboardShouldPersistTaps="handled"
          refreshControl={
            onRefresh && (
              <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} colors={[c.accent]} tintColor={c.accent} progressBackgroundColor={c.surface} />
            )
          }
          contentContainerStyle={[{ paddingTop: insets.top + space.lg, paddingBottom: insets.bottom + space.xxxl, paddingHorizontal: space.lg, gap: space.xl }, style]}
        >
          {children}
        </ScrollView>
      </View>
    );
  }
  return (
    <View onLayout={onLayout} style={[{ flex: 1, backgroundColor: c.bg, paddingTop: insets.top, paddingBottom }, style]}>
      {bar}
      {children}
    </View>
  );
}

export function Header({ title, subtitle, trailing }: { title: string; subtitle?: ReactNode; trailing?: ReactNode }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: space.md, paddingTop: space.sm }}>
      <View style={{ flex: 1, gap: space.xs }}>
        <Text variant="display" accessibilityRole="header">
          {title}
        </Text>
        {typeof subtitle === 'string' ? <Text tone="muted">{subtitle}</Text> : subtitle}
      </View>
      {trailing}
    </View>
  );
}

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';

export interface ButtonProps {
  label: string;
  onPress: () => void;
  variant?: ButtonVariant;
  size?: 'md' | 'sm';
  busy?: boolean;
  disabled?: boolean;
  block?: boolean;
  /** Optional semantic override for the label and border color (tokens;
   * the background follows the variant). */
  tone?: Tone;
  accessibilityHint?: string;
  /** Spoken name when it must differ from the visible label. */
  accessibilityLabel?: string;
}

export function Button({ label, onPress, variant = 'primary', size = 'md', busy, disabled, block, tone, accessibilityHint, accessibilityLabel }: ButtonProps) {
  const { c } = useTheme();
  const off = disabled || busy;
  const palettes: Record<ButtonVariant, { bg: string; fg: string; border: string }> = {
    primary: { bg: c.accent, fg: c.onAccent, border: c.accent },
    secondary: { bg: c.surface, fg: c.text, border: c.line },
    ghost: { bg: 'transparent', fg: c.accent, border: 'transparent' },
    danger: { bg: 'transparent', fg: c.danger, border: c.line },
  };
  const p = palettes[variant];
  // A semantic tone recolors only the label and border; the background
  // stays with the variant (e.g. secondary keeps the surface bg). A
  // transparent border (ghost) has nothing to recolor, so it stays
  // transparent rather than growing a border it never had.
  if (tone) {
    const override = toneColors(c, tone).fg;
    p.fg = override;
    if (p.border !== 'transparent') p.border = override;
  }
  const height = size === 'sm' ? 36 : touch;
  return (
    <Pressable
      onPress={() => onPress()}
      disabled={off}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: !!off, busy: !!busy }}
      hitSlop={(touch - height) / 2}
      style={({ pressed }) => ({
        minHeight: height,
        paddingHorizontal: size === 'sm' ? space.md : space.xl,
        borderRadius: radius.control,
        borderWidth: 1,
        borderColor: p.border,
        backgroundColor: p.bg,
        alignItems: 'center',
        justifyContent: 'center',
        flexDirection: 'row',
        gap: space.sm,
        alignSelf: block ? 'stretch' : 'flex-start',
        opacity: off ? 0.5 : pressed ? 0.8 : 1,
        transform: [{ scale: pressed && !off ? 0.98 : 1 }],
      })}
    >
      {busy && <ActivityIndicator size="small" color={p.fg} />}
      <Text variant={size === 'sm' ? 'meta' : 'bodyStrong'} style={{ color: p.fg, fontFamily: fonts.semibold }}>
        {label}
      </Text>
    </Pressable>
  );
}

export interface FieldProps extends TextInputProps {
  label: string;
  hint?: string;
  error?: string | null;
  mono?: boolean;
  ref?: Ref<TextInput>;
}

export function Field({ label, hint, error, mono, style, ...input }: FieldProps) {
  const { c } = useTheme();
  const [focused, setFocused] = useState(false);
  useAnnounce(error);
  return (
    <View style={{ gap: space.xs + 2 }}>
      {/* The input carries the label itself, so a screen reader stops once per field, not on the caption too. */}
      <Text variant="caption" tone="muted" importantForAccessibility="no" accessibilityElementsHidden>
        {label}
      </Text>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={c.faint}
        selectionColor={c.accent}
        {...input}
        // The error (or the hint) is read with the field when it is focused, not only where it is drawn below it.
        accessibilityHint={fieldAccessibilityHint({ error, hint, own: input.accessibilityHint })}
        onFocus={(e) => {
          setFocused(true);
          input.onFocus?.(e);
        }}
        onBlur={(e) => {
          setFocused(false);
          input.onBlur?.(e);
        }}
        style={[
          {
            minHeight: touch,
            paddingHorizontal: space.md + 2,
            borderRadius: radius.control,
            borderWidth: focused ? 2 : 1,
            borderColor: error ? c.danger : focused ? c.accent : c.line,
            backgroundColor: c.surface,
            color: c.text,
            fontFamily: mono ? fonts.mono : fonts.regular,
            fontSize: 16,
            // Urdu and Arabic input aligns to the right, English to the left, by what is typed.
            textAlign: 'auto',
            writingDirection: 'auto',
            ...(hasArabicScript(typeof input.value === 'string' ? input.value : input.defaultValue) ? { lineHeight: 28 } : null),
          },
          style,
        ]}
      />
      {error ? (
        <Text variant="meta" tone="danger" accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : hint ? (
        <Text variant="meta" tone="muted">
          {hint}
        </Text>
      ) : null}
    </View>
  );
}

export function Group({ title, footer, trailing, children }: { title?: string; footer?: ReactNode; trailing?: ReactNode; children?: ReactNode }) {
  const { c } = useTheme();
  const items = Children.toArray(children).filter(isValidElement);
  return (
    <View style={{ gap: space.sm }}>
      {(title || trailing) && (
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space.xs, minHeight: 24 }}>
          {title ? (
            <Text variant="caption" tone="muted" accessibilityRole="header">
              {title}
            </Text>
          ) : (
            <View />
          )}
          {trailing}
        </View>
      )}
      {items.length > 0 && (
        <View style={{ backgroundColor: c.surface, borderRadius: radius.group, borderWidth: 1, borderColor: c.line, overflow: 'hidden' }}>
          {items.map((child, i) => (
            <Fragment key={child.key ?? i}>
              {i > 0 && <View style={{ height: 1, backgroundColor: c.line, marginStart: space.lg }} />}
              {child}
            </Fragment>
          ))}
        </View>
      )}
      {typeof footer === 'string' ? (
        <Text variant="meta" tone="muted" style={{ paddingHorizontal: space.xs }}>
          {footer}
        </Text>
      ) : (
        footer
      )}
    </View>
  );
}

export interface RowProps {
  title: ReactNode;
  subtitle?: ReactNode;
  mono?: boolean;
  leading?: ReactNode;
  trailing?: ReactNode;
  onPress?: () => void;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  /** For a pressable row that picks one of several (`selected`) or ticks a choice (`checked`): a tick drawn in `trailing` is not read. */
  accessibilityState?: AccessibilityState;
  children?: ReactNode;
}

export function Row({ title, subtitle, mono, leading, trailing, onPress, accessibilityLabel, accessibilityHint, accessibilityState, children }: RowProps) {
  const { c } = useTheme();
  // A pressable is one element to VoiceOver, so a switch, button or menu inside it can never be reached. A trailing
  // slot that holds a control therefore sits beside the row's button instead of inside it.
  const apart = !!onPress && hasControl(trailing, [RecordMenu]);
  // At large text a segmented control or a group of buttons beside the title squeezes the title to nothing, so it
  // moves below the title instead.
  const { fontScale } = useWindowDimensions();
  const stack = stacksTrailing(trailing, fontScale, [Segmented], [RecordMenu]);
  const body = (
    <>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
        {leading}
        <View style={{ flex: 1, gap: 2 }}>
          {typeof title === 'string' ? <Text variant="bodyStrong">{title}</Text> : title}
          {typeof subtitle === 'string' ? (
            <Text variant={mono ? 'data' : 'meta'} tone="muted">
              {subtitle}
            </Text>
          ) : (
            subtitle
          )}
        </View>
        {apart || stack ? null : trailing}
      </View>
      {stack && !apart ? trailing : null}
      {children}
    </>
  );
  const pad: ViewStyle = { paddingHorizontal: space.lg, paddingVertical: space.md + 2, minHeight: touch + 8, justifyContent: 'center', gap: space.md };
  if (!onPress) return <View style={pad}>{body}</View>;
  const button = (
    <Pressable
      onPress={() => onPress()}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
      accessibilityState={accessibilityState}
      android_ripple={{ color: c.raised }}
      style={({ pressed }) => [pad, apart && !stack && { flex: 1, paddingEnd: space.md }, pressed && { backgroundColor: c.raised }]}
    >
      {body}
    </Pressable>
  );
  if (!apart) return button;
  if (stack) {
    return (
      <View>
        {button}
        <View style={{ paddingHorizontal: space.lg, paddingBottom: space.md + 2 }}>{trailing}</View>
      </View>
    );
  }
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
      {button}
      <View style={{ paddingEnd: space.lg }}>{trailing}</View>
    </View>
  );
}

export interface SwitchProps {
  value: boolean;
  onValueChange: (value: boolean) => void;
  accessibilityLabel: string;
  accessibilityHint?: string;
  disabled?: boolean;
}

/** The only switch: never draw one from react-native with your own colours. */
export function Switch({ value, disabled, ...rest }: SwitchProps) {
  const { c } = useTheme();
  const { trackColor, thumbColor } = switchColors(c);
  return (
    <RNSwitch
      {...rest}
      value={value}
      disabled={disabled}
      trackColor={trackColor}
      thumbColor={value ? thumbColor.true : thumbColor.false}
      ios_backgroundColor={trackColor.false}
      // Fixed colours hide Android's own greying, so dim it here.
      style={disabled ? { opacity: 0.5 } : undefined}
    />
  );
}

export function Pill({ label, tone = 'neutral' }: { label: string; tone?: Tone }) {
  const { c } = useTheme();
  const { text, bg } = toneColors(c, tone);
  return (
    <View style={{ backgroundColor: bg, borderRadius: radius.pill, paddingHorizontal: space.sm + 2, paddingVertical: 3, alignSelf: 'flex-start' }}>
      <Text variant="caption" style={{ color: text }}>
        {label}
      </Text>
    </View>
  );
}

export function Dot({ tone = 'ok', size = 10 }: { tone?: Tone; size?: number }) {
  const { c } = useTheme();
  const color = tone === 'neutral' ? c.faint : toneColors(c, tone).fg;
  return <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: color }} />;
}

export interface SegmentedProps<K extends string> {
  options: ReadonlyArray<{ key: K; label: string; a11yLabel?: string }>;
  value: K;
  onChange: (key: K) => void;
  accessibilityLabel: string;
}

export function Segmented<K extends string>({ options, value, onChange, accessibilityLabel }: SegmentedProps<K>) {
  const { c } = useTheme();
  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel={accessibilityLabel}
      // `alignSelf: 'stretch'` fills the width when a column parent
      // stretches the container (standalone usage) while the width stays
      // intrinsic inside a Row's trailing slot. The segments never carry
      // flex themselves: a grow/basis child inside this intrinsic chain
      // collapses Yoga's shrink-to-fit pass (the whole subtree stops
      // rendering — observed on Android, settings-sheet Row trailing slot).
      style={{
        flexDirection: 'row',
        alignSelf: 'stretch',
        justifyContent: 'center',
        backgroundColor: c.raised,
        borderRadius: radius.control + 2,
        padding: 3,
        gap: 3,
      }}
    >
      {options.map((o) => {
        const on = o.key === value;
        return (
          <Pressable
            key={o.key}
            onPress={() => onChange(o.key)}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            accessibilityLabel={o.a11yLabel ?? o.label}
            // 40 high inside a 3 dp padded track: the slop reaches the 48 dp target without overlapping the next segment.
            hitSlop={{ top: slopFor(40), bottom: slopFor(40) }}
            style={{
              paddingHorizontal: space.md,
              minHeight: 40,
              borderRadius: radius.control - 1,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: on ? c.surface : 'transparent',
              borderWidth: on ? 1 : 0,
              borderColor: c.line,
            }}
          >
            <Text variant="meta" style={{ fontFamily: on ? fonts.semibold : fonts.regular, color: on ? c.text : c.muted }}>
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export interface TabBarProps<K extends string> {
  tabs: ReadonlyArray<{ key: K; label: string }>;
  value: K;
  onChange: (key: K) => void;
}

/** Hidden while the keyboard is open: where the phone does shrink the window, it would float above the keyboard. */
export function TabBar<K extends string>({ tabs, value, onChange }: TabBarProps<K>) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  if (useKeyboard()) return null;
  return (
    <View accessibilityRole="tablist" style={{ flexDirection: 'row', backgroundColor: c.surface, borderTopWidth: 1, borderTopColor: c.line, paddingBottom: insets.bottom }}>
      {tabs.map((t) => {
        const on = t.key === value;
        return (
          <Pressable
            key={t.key}
            onPress={() => onChange(t.key)}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            accessibilityLabel={t.label}
            style={{ flex: 1, minHeight: touch + 8, alignItems: 'center', justifyContent: 'center' }}
          >
            <View style={{ position: 'absolute', top: -1, height: 3, width: 40, borderRadius: 2, backgroundColor: on ? c.accent : 'transparent' }} />
            <Text variant="bodyStrong" style={{ color: on ? c.text : c.muted, fontFamily: on ? fonts.semibold : fonts.regular }}>
              {t.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Readout({ value, unit, label, tone }: { value: string; unit?: string; label: string; tone?: Tone }) {
  const { c } = useTheme();
  const color = tone && tone !== 'neutral' ? toneColors(c, tone).fg : c.text;
  return (
    <View accessible accessibilityLabel={`${label}: ${value}${unit ? ` ${unit}` : ''}`} style={{ gap: 2 }}>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: space.xs }}>
        <Text variant="readout" style={{ color }}>
          {value}
        </Text>
        {unit && (
          <Text variant="data" tone="muted">
            {unit}
          </Text>
        )}
      </View>
      <Text variant="meta" tone="muted">
        {label}
      </Text>
    </View>
  );
}

export function Progress({ value }: { value: number | null }) {
  const { c } = useTheme();
  const sweep = useRef(new Animated.Value(0)).current;
  const [width, setWidth] = useState(0);
  useEffect(() => {
    if (value !== null) return;
    const loop = Animated.loop(Animated.timing(sweep, { toValue: 1, duration: 1200, useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [value, sweep]);
  return (
    <View
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      accessibilityRole="progressbar"
      accessibilityValue={value === null ? undefined : { min: 0, max: 100, now: Math.round(value * 100) }}
      accessibilityState={{ busy: value === null }}
      style={{ height: 4, borderRadius: 2, backgroundColor: c.raised, overflow: 'hidden' }}
    >
      {value === null ? (
        <Animated.View
          style={{
            width: '35%',
            height: '100%',
            backgroundColor: c.accent,
            // The bar starts at the leading edge, so in a right-to-left layout the sweep runs the other way.
            transform: [{ translateX: sweep.interpolate({ inputRange: [0, 1], outputRange: I18nManager.isRTL ? [0.35 * width, -width] : [-0.35 * width, width] }) }],
          }}
        />
      ) : (
        <View style={{ width: `${Math.max(0, Math.min(1, value)) * 100}%`, height: '100%', backgroundColor: c.accent }} />
      )}
    </View>
  );
}

export function Notice({ tone = 'neutral', title, children, action }: { tone?: Tone; title?: string; children?: ReactNode; action?: ReactNode }) {
  const { c } = useTheme();
  const { fg, bg, text } = toneColors(c, tone);
  useAnnounce(tone === 'danger' ? [title, typeof children === 'string' ? children : null].filter(Boolean).join('. ') : null);
  return (
    <View
      accessibilityRole={tone === 'danger' ? 'alert' : undefined}
      accessibilityLiveRegion="polite"
      style={{ flexDirection: 'row', backgroundColor: bg, borderRadius: radius.control, overflow: 'hidden' }}
    >
      <View style={{ width: 4, backgroundColor: fg }} />
      <View style={{ flex: 1, padding: space.md, gap: space.xs }}>
        {title && (
          <Text variant="bodyStrong" style={{ color: tone === 'neutral' ? c.text : text }}>
            {title}
          </Text>
        )}
        {typeof children === 'string' ? <Text variant="meta">{children}</Text> : children}
        {action && <View style={{ paddingTop: space.xs }}>{action}</View>}
      </View>
    </View>
  );
}

export function Empty({ title, body, action }: { title: string; body?: string; action?: ReactNode }) {
  return (
    <View style={{ paddingVertical: space.xxxl, paddingHorizontal: space.xl, alignItems: 'center', gap: space.sm }}>
      <Text variant="heading" align="center">
        {title}
      </Text>
      {body && (
        <Text tone="muted" align="center" style={{ maxWidth: 320 }}>
          {body}
        </Text>
      )}
      {action && <View style={{ paddingTop: space.md }}>{action}</View>}
    </View>
  );
}

export interface SheetProps {
  visible: boolean;
  onClose: () => void;
  title: string;
  doneLabel?: string;
  onDone?: () => void;
  children: ReactNode;
}

// Backdrop and Back always call onClose (discard); only the header action calls onDone (commit).
export function Sheet({ visible, onClose, title, doneLabel = 'Done', onDone, children }: SheetProps) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  // A Modal is its own window, so the activity's keyboard resize doesn't reach it: lift the sheet by hand.
  const keyboard = useKeyboard(visible)?.height ?? 0;
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={() => onClose()} statusBarTranslucent navigationBarTranslucent>
      <View style={{ flex: 1, justifyContent: 'flex-end' }}>
        <Pressable onPress={() => onClose()} accessibilityRole="button" accessibilityLabel="Close" style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: '#00000099' }} />
        <View
          accessibilityViewIsModal
          style={{
            backgroundColor: c.bg,
            borderTopLeftRadius: radius.sheet,
            borderTopRightRadius: radius.sheet,
            borderWidth: 1,
            borderColor: c.line,
            maxHeight: '88%',
            // RN's Android keyboard height leaves out the navigation bar, which this edge-to-edge sheet draws under.
            paddingBottom: keyboard > 0 ? keyboard + (Platform.OS === 'android' ? insets.bottom : 0) : insets.bottom,
          }}
        >
          <View style={{ alignItems: 'center', paddingTop: space.sm }}>
            <View style={{ width: 36, height: 4, borderRadius: 2, backgroundColor: c.line }} />
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: space.lg, paddingTop: space.md, gap: space.md }}>
            <Text variant="title" style={{ flex: 1 }} accessibilityRole="header">
              {title}
            </Text>
            <Button label={doneLabel} variant="ghost" size="sm" onPress={onDone ?? onClose} />
          </View>
          <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.xl }} keyboardShouldPersistTaps="handled">
            {children}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

export interface RecordAction {
  label: string;
  onPress: () => void;
  /** Styles the action as destructive and asks for confirmation before running it. */
  destructive?: boolean;
  /** Confirmation copy for a destructive action; defaults to a generic prompt. */
  confirmTitle?: string;
  confirmMessage?: string;
  confirmLabel?: string;
}

/** Runs `onConfirm` only after the person agrees. Wraps the native alert so every app words it the same way. */
export function confirmAction({ title, message, confirmLabel = 'Delete', onConfirm }: { title: string; message?: string; confirmLabel?: string; onConfirm: () => void }) {
  Alert.alert(title, message, [
    { text: 'Cancel', style: 'cancel' },
    { text: confirmLabel, style: 'destructive', onPress: onConfirm },
  ]);
}

/**
 * Three-dot trigger for a record row. Opens a sheet listing the record's actions
 * (typically Edit and Delete). Destructive actions confirm before they run.
 * Put it in a Row's `trailing` slot.
 */
export function RecordMenu({ title, actions, accessibilityLabel }: { title: string; actions: RecordAction[]; accessibilityLabel?: string }) {
  const { c } = useTheme();
  const [open, setOpen] = useState(false);
  const run = (a: RecordAction) => {
    setOpen(false);
    // Let the sheet finish closing first. Android drops an alert opened mid-dismiss, and iOS won't present a Modal while one is closing,
    // so a sheet opened from an action would never appear.
    if (!a.destructive) return void setTimeout(a.onPress, 250);
    setTimeout(() => confirmAction({ title: a.confirmTitle ?? `${a.label} this?`, message: a.confirmMessage ?? 'This can\u2019t be undone.', confirmLabel: a.confirmLabel ?? a.label, onConfirm: a.onPress }), 250);
  };
  return (
    <>
      <Pressable
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel ?? `More actions for ${title}`}
        hitSlop={space.xs}
        android_ripple={{ color: c.raised, radius: 22, borderless: true }}
        style={({ pressed }) => ({ width: touch, height: touch, alignItems: 'center', justifyContent: 'center', gap: 3, borderRadius: touch / 2, backgroundColor: pressed ? c.raised : 'transparent' })}
      >
        {[0, 1, 2].map((i) => (
          <View key={i} style={{ width: 4, height: 4, borderRadius: 2, backgroundColor: c.muted }} />
        ))}
      </Pressable>
      <Sheet visible={open} onClose={() => setOpen(false)} title={title} doneLabel="Cancel">
        <Group>
          {actions.map((a) => (
            <Pressable
              key={a.label}
              onPress={() => run(a)}
              accessibilityRole="button"
              accessibilityLabel={a.label}
              android_ripple={{ color: c.raised }}
              style={({ pressed }) => ({ paddingHorizontal: space.lg, minHeight: touch + 8, justifyContent: 'center', backgroundColor: pressed ? c.raised : 'transparent' })}
            >
              <Text variant="bodyStrong" tone={a.destructive ? 'danger' : 'text'}>
                {a.label}
              </Text>
            </Pressable>
          ))}
        </Group>
      </Sheet>
    </>
  );
}

/** Convenience: the standard Edit + Delete pair, in that order, either optional. */
export function editDeleteActions({ onEdit, onDelete, noun = 'item', name }: { onEdit?: () => void; onDelete?: () => void; noun?: string; name?: string }): RecordAction[] {
  const out: RecordAction[] = [];
  if (onEdit) out.push({ label: 'Edit', onPress: onEdit });
  if (onDelete) {
    out.push({
      label: 'Delete',
      onPress: onDelete,
      destructive: true,
      confirmTitle: name ? `Delete \u201c${name}\u201d?` : `Delete this ${noun}?`,
      confirmMessage: 'This can\u2019t be undone.',
    });
  }
  return out;
}
