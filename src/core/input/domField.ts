import type { DomField, FieldOptions } from './field';

export interface DomFieldEnv {
  host: HTMLElement;
  /** In client pixels. */
  cellRect(col: number, row: number): { x: number; y: number; width: number; height: number };
}

const ATTRIBUTES = {
  'data-atomic-tui-field': '',
  autocomplete: 'off',
  autocorrect: 'off',
  autocapitalize: 'off',
  spellcheck: 'false',
  'aria-label': 'text field',
  // No form owner: Enter must not submit a form that the host has put its page in.
  form: '',
} as const;

// Below 16px, iOS zooms the page. `white-space` only saves the browser from wrapping everything at 2px.
const STYLE =
  'position:absolute;left:0;top:0;width:2px;height:1em;opacity:0;padding:0;border:0;margin:0;outline:none;resize:none;' +
  'overflow:hidden;caret-color:transparent;pointer-events:none;font-size:16px;white-space:pre';

const CHANGES = ['input', 'keyup', 'select', 'selectionchange'] as const;
const COMPOSITION = ['compositionstart', 'compositionupdate', 'compositionend'] as const;
/** What is typed here is no business of the page around it. */
const PRIVATE = ['keydown', 'keyup', 'keypress', 'beforeinput', 'input', 'change', 'cut', 'copy', 'paste', ...COMPOSITION] as const;

/** A hidden field in the page, with the focus. */
export function createDomField(env: DomFieldEnv, options: FieldOptions): DomField {
  const { host } = env;
  const { ownerDocument: page } = host;
  const element = page.createElement(options.multiline ? 'textarea' : 'input');
  if (!options.multiline) element.setAttribute('type', options.password ? 'password' : 'text');
  for (const [name, value] of Object.entries(ATTRIBUTES)) element.setAttribute(name, value);
  element.style.cssText = STYLE;

  let composing = false;
  let closed = false;
  const read = () => ({
    value: element.value,
    start: element.selectionStart ?? 0,
    end: element.selectionEnd ?? 0,
    direction: element.selectionDirection ?? 'none',
    composing,
  });
  let last = read();
  /** Some browsers tell of a change made here while it is made. */
  let writing = false;
  const write = (change: () => void): void => {
    writing = true;
    change();
    writing = false;
    last = read();
  };
  const check = (): void => {
    if (closed || writing) return;
    const now = read();
    const same =
      now.value === last.value && now.start === last.start && now.end === last.end &&
      now.direction === last.direction && now.composing === last.composing;
    if (same) return;
    last = now;
    options.onChange();
  };
  const onComposition = (event: Event): void => {
    composing = event.type !== 'compositionend';
    check();
  };
  const hide = (event: Event): void => event.stopPropagation();

  const onBeforeInput = (event: Event): void => {
    const { inputType } = event as InputEvent;
    if (!options.onHistory || (inputType !== 'historyUndo' && inputType !== 'historyRedo')) return;
    event.preventDefault();
    if (!closed) options.onHistory(inputType === 'historyUndo' ? 'undo' : 'redo');
  };

  element.addEventListener('beforeinput', onBeforeInput);
  for (const type of PRIVATE) element.addEventListener(type, hide);
  for (const type of CHANGES) element.addEventListener(type, check);
  for (const type of COMPOSITION) element.addEventListener(type, onComposition);
  // Some browsers report the selection of a field only here.
  page.addEventListener('selectionchange', check);

  const focus = (): void => element.focus({ preventScroll: true });
  host.append(element);
  focus();

  return {
    get value() {
      return element.value;
    },
    get selectionStart() {
      return element.selectionStart ?? 0;
    },
    get selectionEnd() {
      return element.selectionEnd ?? 0;
    },
    get selectionDirection() {
      return element.selectionDirection ?? 'none';
    },
    get composing() {
      return composing;
    },
    setValue(value) {
      if (element.value === value) return;
      write(() => {
        element.value = value;
      });
    },
    setSelection(start, end, direction = 'none') {
      const { selectionStart, selectionEnd, selectionDirection } = element;
      const same = start === selectionStart && end === selectionEnd && (start === end || direction === selectionDirection);
      if (!same) write(() => element.setSelectionRange(start, end, direction));
    },
    place(col, row) {
      const cell = env.cellRect(col, row);
      const around = element.offsetParent ?? host;
      const box = around.getBoundingClientRect();
      const { left, top, right, bottom } = host.getBoundingClientRect();
      // Kept inside the host: the browser scrolls to a field that is typed in, also in a page that can't scroll otherwise.
      const x = Math.max(left, Math.min(cell.x, right - 2));
      const y = Math.max(top, Math.min(cell.y, bottom - 16));
      element.style.left = `${x - box.left - around.clientLeft + around.scrollLeft}px`;
      element.style.top = `${y - box.top - around.clientTop + around.scrollTop}px`;
    },
    focus() {
      if (!closed && (element.getRootNode() as Document | ShadowRoot).activeElement !== element) focus();
    },
    reopen() {
      if (closed) return;
      element.blur();
      // Not every browser says that this ended a composition.
      composing = false;
      check();
      if (!closed) focus();
    },
    close() {
      if (closed) return;
      closed = true;
      page.removeEventListener('selectionchange', check);
      element.remove();
    },
  };
}
