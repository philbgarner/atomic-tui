export interface FieldOptions {
  multiline: boolean;
  password: boolean;
  /** The user changed the value or the selection, or began or ended a composition. */
  onChange(): void;
  /**
   * Undo or redo was asked for in another way than by a key, such as from the browser's menu. Without this the browser does
   * it, and it may undo what was typed elsewhere on the page.
   */
  onHistory?(step: 'undo' | 'redo'): void;
}
type SelectionDirection = 'forward' | 'backward' | 'none';

/** The hidden field that the browser types into for the focused control. Offsets count UTF-16 units, as in the DOM. */
export interface DomField {
  readonly value: string;
  readonly selectionStart: number;
  readonly selectionEnd: number;
  readonly selectionDirection: SelectionDirection;
  /** An input method is still working on the text: leave the value and the selection alone. */
  readonly composing: boolean;
  /** Never calls `onChange`. */
  setValue(value: string): void;
  /** Never calls `onChange`. */
  setSelection(start: number, end: number, direction?: SelectionDirection): void;
  /** Put it at a cell of the grid, for the window of an input method. */
  place(col: number, row: number): void;
  /** Take the browser's focus back if something else on the page has it. */
  focus(): void;
  /** Lose the focus and take it again: raises the keyboard of a phone, and ends a composition. */
  reopen(): void;
  /** Remove it. Nothing is reported afterwards. */
  close(): void;
}
