/** The library version; matches `version` in package.json. */
export const VERSION: string = '0.1.0';

export {
  CUSTOM_GLYPH_FIRST,
  CUSTOM_GLYPH_LAST,
  NO_GLYPH,
  REPLACEMENT_GLYPH,
  measureText,
  toGlyphId,
  toGlyphIds,
  type Glyph,
} from './glyphs/codepoints';
export { TRANSPARENT, parseColor, rgb, rgba, toColor, unpackColor, withAlpha, type Color } from './buffer/color';
export type { BorderChars, BorderStyle } from './buffer/box';
export {
  CELL_WORDS,
  DEFAULT_FG,
  GLYPH_MASK,
  SOLID,
  createBuffer,
  type BoxOptions,
  type Cell,
  type CellPainter,
  type CellStyle,
  type LineOptions,
  type TextBuffer,
} from './buffer/buffer';
export {
  createLayerStack,
  type Layer,
  type LayerHit,
  type LayerProps,
  type LayerStack,
  type StackChange,
} from './buffer/layers';
export { decodeBakedFont, type BakedFont } from './glyphs/bakedFont';
export { ibmVga9x16 } from './font/ibmVga9x16';
export type { GlyphRows, ImageLike } from './glyphs/shapes';
export {
  createGlyphAtlas,
  type ArtOptions,
  type AtlasChanges,
  type CustomGlyph,
  type GlyphArt,
  type GlyphAtlas,
  type GlyphOptions,
  type RowRange,
} from './glyphs/atlas';
export {
  createFrameScheduler,
  frames,
  type FramePhase,
  type FrameScheduler,
  type FrameSource,
  type FrameTask,
} from './frame';
export { defineEffect, type EffectDef, type EffectParams, type EffectValue } from './effects/effect';
export { crt, dissolve, glow, wave } from './effects/builtins';
export type { CellRect, EffectHandle, EffectTarget } from './effects/attachments';
export type { GridMetrics, PixelRect } from './render/geometry';
export { createRenderer, type Renderer, type RendererOptions } from './render/renderer';
export { easeIn, easeInOut, easeOut, linear, steps, type Easing } from './animation/easing';
export { TYPE_SPEED, frameAt, lerp, mixColor, revealText, typeDuration } from './animation/values';
export {
  DEFAULT_DURATION,
  MAX_FRAME_DELTA,
  animations,
  createAnimator,
  type Animation,
  type AnimationEnd,
  type Animator,
  type AnimatorOptions,
  type MotionQuery,
  type PlayOptions,
} from './animation/animator';
export {
  closeLayer,
  fadeLayer,
  moveLayer,
  openLayer,
  type FrameOptions,
  type LayerMotionOptions,
  type MoveOptions,
} from './animation/layerMotion';
export {
  createTheme,
  defaultTheme,
  type ControlStyles,
  type Theme,
  type ThemeColors,
  type ThemeFrames,
  type ThemeGlyphs,
  type ThemeInput,
} from './theme/theme';
export type { Align, Anchor, ContentBox, ContentLayout, Extent, FloatPlacement, Insets, LayoutProps, Size } from './ui/layout';
export {
  LAYER_ORDER,
  changeValue,
  currentValue,
  defineControl,
  type CommonProps,
  type ControlDef,
  type ControlView,
  type EffectUse,
  type NodeProps,
} from './ui/control';
export { createNode, type UiNode } from './ui/node';
export { keepParts, part, type PartSpec } from './ui/parts';
export {
  MIN_POPUP_ROWS,
  anchorRect,
  placePopup,
  type PopupAlign,
  type PopupAnchor,
  type PopupOptions,
  type PopupPlacement,
  type PopupSide,
} from './ui/popup';
export { createUi, type Ui, type UiOptions, type UiRenderer } from './ui/ui';
export { createInput, type Input, type InputOptions } from './input/input';
export type { UiInput } from './input/controller';
export type { DomField, FieldOptions } from './input/field';
export type { Side } from './input/router';
export type { Direction } from './input/focusOrder';
export {
  isActivateKey,
  type ModalOptions,
  type Modifiers,
  type PointerKind,
  type UiKeyEvent,
  type UiPointerEvent,
  type UiWheelEvent,
} from './input/events';
export { chooseScale, type ScaleChoice } from './ui/minGrid';
export { createTui, type Tui, type TuiOptions } from './ui/tui';
export { column, row, spacer, stack, type GroupProps } from './controls/containers';
export { plainText, sameRich, toSpans, type RichText, type TextLine, type TextSpan } from './text/rich';
export { lineCols, measureRich, paintLine, truncateLine, wrapText, type WrapOptions } from './text/wrap';
export { LOG_CAPACITY, createLog, type LogEntry, type MessageLog } from './text/log';
export { label, text, type LabelProps, type TextAlign, type TextProps, type TextStyle } from './controls/text';
export { closeButtonAt, frameHeadingCols, paintFrame, type PaintFrameOptions } from './controls/frame';
export {
  isOpen,
  openChanged,
  openLayerAdded,
  openState,
  openVisible,
  type FrameLook,
  type OpenProps,
  type OpenState,
} from './controls/openClose';
export {
  maxOffset,
  paintScrollbar,
  scrollKey,
  scrollbarDrag,
  scrollbarGrab,
  scrollbarStyle,
  scrollbarTarget,
  thumbOf,
  type ScrollMetrics,
  type ScrollbarStyle,
} from './controls/scrollbar';
export { RESIZE_MIN, windowControl, type WindowProps, type WindowState, type WindowStyle } from './controls/window';
export { panel, type PanelProps, type PanelStyle } from './controls/panel';
export { scrollBox, scrollBoxTo, type ScrollProps, type ScrollState, type ScrollStyle } from './controls/scroll';
export { LOG_FADE_MS, messageLog, type MessageLogProps, type MessageLogState, type MessageLogStyle } from './controls/messageLog';
export { draw, type DrawProps } from './controls/draw';
export { button, type ButtonProps, type ButtonStyle } from './controls/button';
export {
  list,
  listOffset,
  listSelected,
  type ListItem,
  type ListProps,
  type ListState,
  type ListStyle,
} from './controls/list';
export { menu, type MenuProps, type MenuState, type MenuStyle } from './controls/menu';
export { selectedTab, tab, tabs, type TabProps, type TabsProps, type TabsState, type TabsStyle } from './controls/tabs';
export { dialogControl, type DialogButton, type DialogProps, type DialogStyle } from './controls/dialog';
export { icon, type IconProps, type IconSpec, type IconStyle } from './controls/icon';
export { bar, type BarProps, type BarStyle } from './controls/bar';
export { tooltip, type TooltipProps, type TooltipStyle } from './controls/tooltip';
export { itemGrid, type Item, type ItemGridProps, type ItemGridStyle } from './controls/itemGrid';
export type { SlotRef } from './controls/itemDrag';
export type { FieldStyle } from './controls/textCommon';
export { textField, type TextFieldProps } from './controls/textField';
export { textArea, type TextAreaProps, type TextAreaStyle } from './controls/textArea';
export { checkbox, type CheckboxProps, type CheckboxStyle } from './controls/checkbox';
export { radioGroup, type RadioGroupProps, type RadioGroupStyle } from './controls/radioGroup';
export { slider, type SliderProps, type SliderStyle } from './controls/slider';
export { dropdown, type DropdownProps, type DropdownStyle } from './controls/dropdown';
export { colorPicker, type ColorPickerProps, type ColorPickerStyle } from './controls/colorPicker';
export type { PopupPanelStyle } from './controls/popupPanel';
