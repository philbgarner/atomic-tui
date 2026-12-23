import { describe, expect, it, vi } from 'vitest';
import { changeValue, currentValue, type ValueView } from './control';

const view = (props: ValueView<number>['props'], value = 1) => ({ props, state: { value }, setState: vi.fn() });

describe('changeValue', () => {
  it('stores the value when the control holds it', () => {
    const onChange = vi.fn();
    const c = view({ onChange });
    expect(currentValue(c)).toBe(1);
    changeValue(c, 2);
    expect(c.setState).toHaveBeenCalledWith({ value: 2 });
    expect(onChange).toHaveBeenCalledWith(2);
  });

  it('only reports it when the host holds it', () => {
    const onChange = vi.fn();
    const c = view({ value: 5, onChange });
    expect(currentValue(c)).toBe(5);
    changeValue(c, 2);
    expect(c.setState).not.toHaveBeenCalled();
    expect(onChange).toHaveBeenCalledWith(2);
  });

  it('does nothing for the current value', () => {
    const onChange = vi.fn();
    const c = view({ value: 5, onChange });
    changeValue(c, 5);
    changeValue(view({ onChange }, NaN), NaN);
    expect(onChange).not.toHaveBeenCalled();
  });
});
