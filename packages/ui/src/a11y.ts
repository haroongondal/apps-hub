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
export function hasControl(node: unknown, controlTypes: readonly unknown[] = [], depth = 0): boolean {
  if (depth > 12 || node === null || typeof node !== 'object') return false;
  if (Array.isArray(node)) return node.some((n) => hasControl(n, controlTypes, depth + 1));
  const el = node as { type?: unknown; props?: Record<string, unknown> | null };
  if (!el.props || typeof el.props !== 'object') return false;
  if (el.type !== undefined && controlTypes.includes(el.type)) return true;
  if (CONTROL_PROPS.some((k) => typeof el.props?.[k] === 'function')) return true;
  return hasControl(el.props.children, controlTypes, depth + 1);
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
