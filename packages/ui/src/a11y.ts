// Accessibility rules the components share. Pure TypeScript, no React Native, so `node --test` can check them.

import type { TypeVariant } from './tokens.ts';

/**
 * The largest font scale each type variant follows. Body text is never capped (WCAG 1.4.4 asks for 200%). The big
 * variants stop at 1.5 times: at iOS's largest accessibility sizes (about 3 times) a 40 pt readout or a 34 pt
 * headline no longer fits a tile or a phone's width, and 1.5 times is still bigger than body text at 200%.
 */
export const MAX_FONT_SCALE: Readonly<Partial<Record<TypeVariant, number>>> = { display: 1.5, title: 1.5, readout: 1.5 };

/** The `maxFontSizeMultiplier` for a variant; `undefined` leaves the system scale alone. */
export function maxFontScaleFor(variant: TypeVariant): number | undefined {
  return MAX_FONT_SCALE[variant];
}

const CONTROL_PROPS = ['onPress', 'onLongPress', 'onValueChange', 'onChange', 'onChangeText'] as const;

/**
 * True when a React element tree (as written in JSX, not rendered) holds something a person can operate: an element
 * with a press, change or value handler, or one of `controlTypes` (components such as RecordMenu whose handlers are
 * inside). A pressable Row puts such a slot beside its button, because VoiceOver treats a pressable as one element
 * and never reaches a control inside it.
 */
export function hasControl(node: unknown, controlTypes: readonly unknown[] = []): boolean {
  return countControls(node, controlTypes) > 0;
}

type Element = { type?: unknown; props?: Record<string, unknown> | null };

function asElement(node: unknown): Element | null {
  if (node === null || typeof node !== 'object' || Array.isArray(node)) return null;
  const el = node as Element;
  return el.props && typeof el.props === 'object' ? el : null;
}

/** How many separate controls the tree holds. A control's own insides are not counted again. */
export function countControls(node: unknown, controlTypes: readonly unknown[] = [], depth = 0): number {
  if (depth > 12) return 0;
  if (Array.isArray(node)) return node.reduce<number>((n, child) => n + countControls(child, controlTypes, depth + 1), 0);
  const el = asElement(node);
  if (!el) return 0;
  if (el.type !== undefined && controlTypes.includes(el.type)) return 1;
  if (CONTROL_PROPS.some((k) => typeof el.props?.[k] === 'function')) return 1;
  return countControls(el.props?.children, controlTypes, depth + 1);
}

function containsType(node: unknown, types: readonly unknown[], depth = 0): boolean {
  if (depth > 12 || types.length === 0) return false;
  if (Array.isArray(node)) return node.some((child) => containsType(child, types, depth + 1));
  const el = asElement(node);
  if (!el) return false;
  return (el.type !== undefined && types.includes(el.type)) || containsType(el.props?.children, types, depth + 1);
}

/** From this font scale up, a wide control no longer fits beside a row's title. */
export const LARGE_FONT_SCALE = 1.3;

/**
 * True when a row's trailing slot should move below the title: the person uses large text (`fontScale` at least
 * 1.3) and the slot holds a wide control, either one of `wideTypes` (a segmented control) or two or more controls
 * side by side (a stepper, a pair of buttons). At normal sizes, and for a single switch or menu, the row is unchanged.
 */
export function stacksTrailing(trailing: unknown, fontScale: number, wideTypes: readonly unknown[] = [], controlTypes: readonly unknown[] = []): boolean {
  if (!(fontScale >= LARGE_FONT_SCALE)) return false;
  return containsType(trailing, wideTypes) || countControls(trailing, controlTypes) >= 2;
}

// Ionicons and MaterialIcons names that point along the reading direction. They flip in a right-to-left layout.
const DIRECTIONAL_ICON = /^(arrow|chevron|caret)-(back|forward)(-outline|-sharp|-circle(-outline|-sharp)?)?$/;

/** True for an icon that points back or forward and so must be mirrored when the layout is right to left (Urdu). */
export function mirrorsInRtl(icon: string): boolean {
  return DIRECTIONAL_ICON.test(icon);
}

/** The transform that mirrors a directional icon in a right-to-left layout, or nothing. */
export function rtlIconTransform(icon: string, isRTL: boolean): { transform: { scaleX: number }[] } | null {
  return isRTL && mirrorsInRtl(icon) ? { transform: [{ scaleX: -1 }] } : null;
}

/** What a field's input says after its name: the error when there is one, else the hint, unless the screen gave its own. */
export function fieldAccessibilityHint({ error, hint, own }: { error?: string | null; hint?: string; own?: string }): string | undefined {
  if (own) return own;
  if (error) return error;
  return hint || undefined;
}

/** Extra touch area so a control of `size` reaches the 48 dp target (Android) on each side; never negative. */
export function slopFor(size: number, target = 48): number {
  return Math.max(0, Math.ceil((target - size) / 2));
}
