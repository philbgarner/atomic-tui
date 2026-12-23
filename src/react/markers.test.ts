// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createNode, text, type UiNode } from '../core/index';
import { createMarkerTree } from './markers';

const make = () => createNode(text, { text: '' });
const element = (...children: (Element | string)[]) => {
  const div = document.createElement('div');
  div.append(...children);
  return div;
};
function setup(...children: Element[]) {
  const container = element(...children);
  const root = make();
  const onChange = vi.fn();
  return { container, root, onChange, tree: createMarkerTree(container, root, onChange) };
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

afterEach(() => vi.restoreAllMocks());

describe('createMarkerTree', () => {
  it('nests nodes as their elements are, in order, through other elements', () => {
    const [a, b, c, d] = [element(), element(), element(), element()];
    const [na, nb, nc, nd] = [make(), make(), make(), make()];
    a.append(b, element(c));
    const { tree, root, onChange } = setup(a, element(d));
    // Effects run for the inner ones first.
    ([[c, nc], [b, nb], [a, na], [d, nd]] as [Element, UiNode][]).forEach(([el, node]) => tree.register(el, node));
    expect(onChange).toHaveBeenCalledTimes(4);
    tree.sync();
    expect(root.children).toEqual([na, nd]);
    expect(na.children).toEqual([nb, nc]);
  });

  it('notices a move that registers nothing', async () => {
    const [a, b] = [element(), element()];
    const [na, nb] = [make(), make()];
    const { tree, root, container, onChange } = setup(a, b);
    tree.register(a, na);
    tree.register(b, nb);
    tree.sync();
    onChange.mockClear();
    container.append(a);
    await settle();
    expect(onChange).toHaveBeenCalled();
    tree.sync();
    expect(root.children).toEqual([nb, na]);
    const setChildren = vi.spyOn(root, 'setChildren');
    tree.sync();
    expect(setChildren).not.toHaveBeenCalled();
  });

  it('takes nodes out, keeping what was inside', () => {
    const inner = element();
    const outer = element(inner);
    const [no, ni] = [make(), make()];
    const { tree, root } = setup(outer);
    const remove = tree.register(outer, no);
    tree.register(inner, ni);
    tree.sync();
    remove();
    tree.sync();
    expect(root.children).toEqual([ni]);
    tree.register(outer, no);
    tree.sync();
    expect([root.children, no.children]).toEqual([[no], [ni]]);
  });

  it('is harmless after destroy', () => {
    const a = element();
    const { tree, root, onChange } = setup(a);
    const remove = tree.register(a, make());
    tree.sync();
    tree.destroy();
    onChange.mockClear();
    remove();
    tree.register(a, make());
    tree.sync();
    expect(onChange).not.toHaveBeenCalled();
    expect(root.children).toHaveLength(1);
  });

  it('warns once about text that would not be shown', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const a = element('stray');
    const { tree } = setup(element(' \n '), a);
    tree.register(a, make());
    tree.sync();
    tree.register(a, make());
    tree.sync();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain('"stray"');
  });
});
