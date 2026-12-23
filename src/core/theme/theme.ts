import { borderIds, type BorderStyle } from '../buffer/box';
import { toColor, type Color } from '../buffer/color';
import type { BarStyle } from '../controls/bar';
import type { ButtonStyle } from '../controls/button';
import type { CheckboxStyle } from '../controls/checkbox';
import type { ColorPickerStyle } from '../controls/colorPicker';
import type { DialogStyle } from '../controls/dialog';
import type { DropdownStyle } from '../controls/dropdown';
import type { IconStyle } from '../controls/icon';
import type { ItemGridStyle } from '../controls/itemGrid';
import type { ListStyle } from '../controls/list';
import type { MenuStyle } from '../controls/menu';
import type { MessageLogStyle } from '../controls/messageLog';
import type { PanelStyle } from '../controls/panel';
import type { PopupPanelStyle } from '../controls/popupPanel';
import type { RadioGroupStyle } from '../controls/radioGroup';
import type { ScrollStyle } from '../controls/scroll';
import type { SliderStyle } from '../controls/slider';
import type { TabsStyle } from '../controls/tabs';
import type { TextStyle } from '../controls/text';
import type { TextAreaStyle } from '../controls/textArea';
import type { FieldStyle } from '../controls/textCommon';
import type { TooltipStyle } from '../controls/tooltip';
import type { WindowStyle } from '../controls/window';
import type { Glyph } from '../glyphs/codepoints';

/** Packed colours, by role. */
export interface ThemeColors {
  text: number;
  textDim: number;
  textStrong: number;
  /** Panels. */
  surface: number;
  /** Fields and headers on a panel. */
  surfaceRaised: number;
  border: number;
  title: number;
  accent: number;
  /** Drawn on `accent`. */
  accentText: number;
  /** Background. */
  hover: number;
  /** Background. */
  pressed: number;
  /** Text. */
  disabled: number;
  good: number;
  warning: number;
  danger: number;
  info: number;
}
export interface ThemeFrames {
  window: BorderStyle;
  dialog: BorderStyle;
  group: BorderStyle;
}
export interface ThemeGlyphs {
  tick: Glyph;
  cross: Glyph;
  bullet: Glyph;
  up: Glyph;
  down: Glyph;
  left: Glyph;
  right: Glyph;
  barFull: Glyph;
  barEmpty: Glyph;
  scrollTrack: Glyph;
  scrollThumb: Glyph;
}
/** Style overrides for one kind of control. Each kind of control adds its own optional entry. */
export interface ControlStyles {
  text?: Partial<TextStyle>;
  label?: Partial<TextStyle>;
  window?: Partial<WindowStyle>;
  panel?: Partial<PanelStyle>;
  scroll?: Partial<ScrollStyle>;
  log?: Partial<MessageLogStyle>;
  button?: Partial<ButtonStyle>;
  list?: Partial<ListStyle>;
  /** Of submenus too. */
  menu?: Partial<MenuStyle>;
  tabs?: Partial<TabsStyle>;
  dialog?: Partial<DialogStyle>;
  bar?: Partial<BarStyle>;
  icon?: Partial<IconStyle>;
  itemGrid?: Partial<ItemGridStyle>;
  /** Of the tooltips of items too. */
  tooltip?: Partial<TooltipStyle>;
  /** Of the hex field in a colour picker too. */
  textField?: Partial<FieldStyle>;
  textArea?: Partial<TextAreaStyle>;
  checkbox?: Partial<CheckboxStyle>;
  radioGroup?: Partial<RadioGroupStyle>;
  slider?: Partial<SliderStyle>;
  dropdown?: Partial<DropdownStyle>;
  colorPicker?: Partial<ColorPickerStyle>;
  /** What opens from a dropdown and a colour picker. */
  popupPanel?: Partial<PopupPanelStyle>;
}
export interface Theme {
  readonly colors: Readonly<ThemeColors>;
  readonly frames: Readonly<ThemeFrames>;
  readonly glyphs: Readonly<ThemeGlyphs>;
  /** By the `name` of a control's definition. */
  readonly controls: ControlStyles & { readonly [name: string]: object | undefined };
  /** False: controls change at once and nothing loops. */
  readonly animations: boolean;
}
export interface ThemeInput {
  colors?: { [K in keyof ThemeColors]?: Color };
  frames?: Partial<ThemeFrames>;
  glyphs?: Partial<ThemeGlyphs>;
  controls?: Theme['controls'];
  animations?: boolean;
}

/** A new object with every change applied; later ones win and undefined values are skipped. */
export function mergeDefined<T extends object>(base: T, ...changes: (Partial<T> | undefined)[]): T {
  const merged = new Map<string, unknown>(Object.entries(base));
  for (const change of changes) {
    for (const [key, value] of Object.entries(change ?? {})) {
      if (value !== undefined) merged.set(key, value);
    }
  }
  return Object.fromEntries(merged) as T;
}

/** The overrides for one kind of control. Own keys only: a control may be called `constructor`. */
export function controlOverrides(controls: Theme['controls'], name: string): object | undefined {
  return Object.hasOwn(controls, name) ? controls[name] : undefined;
}

function mergeControls(base: Theme['controls'], changes: Theme['controls']): Theme['controls'] {
  const merged = new Map<string, object | undefined>(Object.entries(base));
  for (const [name, change] of Object.entries(changes)) {
    if (change) merged.set(name, { ...controlOverrides(base, name), ...change });
  }
  return Object.fromEntries(merged);
}

function freezeTheme(theme: Theme): Theme {
  Object.freeze(theme.colors);
  Object.freeze(theme.frames);
  Object.freeze(theme.glyphs);
  Object.freeze(theme.controls);
  return Object.freeze(theme);
}

/** Dark and neutral, with an amber accent. */
export const defaultTheme: Theme = freezeTheme({
  colors: {
    text: 0xc0c0c0ff,
    textDim: 0x787878ff,
    textStrong: 0xffffffff,
    surface: 0x0c0c0eff,
    surfaceRaised: 0x1a1a1eff,
    border: 0x5a5a60ff,
    title: 0xffb000ff,
    accent: 0xffb000ff,
    accentText: 0x0c0c0eff,
    hover: 0x2c2c32ff,
    pressed: 0x44444cff,
    disabled: 0x505054ff,
    good: 0x6abf40ff,
    warning: 0xe8a020ff,
    danger: 0xe04830ff,
    info: 0x4a9fd8ff,
  },
  frames: { window: 'single', dialog: 'single', group: 'single' },
  glyphs: {
    tick: '✓',
    cross: 'x',
    bullet: '•',
    up: '▲',
    down: '▼',
    left: '◄',
    right: '►',
    barFull: '█',
    barEmpty: ' ',
    scrollTrack: '░',
    scrollThumb: '█',
  },
  controls: {},
  animations: true,
});

/** `base` with the given parts changed. Throws for an invalid colour or frame. */
export function createTheme(input: ThemeInput = {}, base: Theme = defaultTheme): Theme {
  const colors = Object.fromEntries(
    Object.entries(input.colors ?? {})
      .filter(([, color]) => color !== undefined)
      .map(([role, color]) => [role, toColor(color)]),
  ) as Partial<ThemeColors>;
  const frames = mergeDefined<ThemeFrames>(base.frames, input.frames);
  for (const frame of Object.values(frames) as BorderStyle[]) borderIds(frame);
  return freezeTheme({
    colors: mergeDefined<ThemeColors>(base.colors, colors),
    frames,
    glyphs: mergeDefined<ThemeGlyphs>(base.glyphs, input.glyphs),
    controls: mergeControls(base.controls, input.controls ?? {}),
    animations: input.animations ?? base.animations,
  });
}
