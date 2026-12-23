import { describe, expect, it } from 'vitest';
import type { CellRect } from '../effects/attachments';
import {
  distribute, intersect, layoutTree,
  type Anchor, type ContentBox, type ContentLayout, type Extent, type FloatPlacement, type LayoutBox, type LayoutProps,
} from './layout';

interface FakeOptions {
  claim?: number;
  keep?: number;
  floating?: boolean;
  late?: boolean;
  ownLayer?: boolean;
  measure?: (maxCols: number) => Extent;
  content?: ContentLayout;
  placeFloat?: (size: Extent, screen: Extent) => FloatPlacement | null;
}
class Fake implements LayoutBox {
  rect: CellRect = { x: -1, y: -1, cols: -1, rows: -1 };
  clip: CellRect = this.rect;
  content: ContentBox | null = null;
  shown = false;
  readonly layoutProps: LayoutProps;
  readonly boxes: readonly Fake[];
  private readonly options: FakeOptions;
  constructor(layoutProps: LayoutProps, options: FakeOptions, boxes: readonly Fake[]) {
    this.layoutProps = layoutProps;
    this.options = options;
    this.boxes = boxes;
  }
  get floating() {
    return this.options.floating ?? false;
  }
  get claim() {
    return this.options.claim ?? 0;
  }
  get keep() {
    return this.options.keep ?? 0;
  }
  get late() {
    return this.options.late ?? false;
  }
  get ownLayer() {
    return this.options.ownLayer ?? this.floating;
  }
  measureOwn(maxCols: number) {
    return this.options.measure?.(maxCols) ?? null;
  }
  contentLayout() {
    return this.options.content ?? null;
  }
  placeFloat(size: Extent, screen: Extent) {
    return this.options.placeFloat?.(size, screen) ?? null;
  }
  place(rect: CellRect, clip: CellRect, content: ContentBox | null, shown: boolean) {
    Object.assign(this, { rect, clip, content, shown });
  }
  get at() {
    const { x, y, cols, rows } = this.rect;
    return [x, y, cols, rows];
  }
}

const leaf = (cols: number, rows: number, props: LayoutProps = {}) => new Fake(props, { measure: () => ({ cols, rows }) }, []);
const wrapping = (length: number) =>
  new Fake({}, { measure: (max) => ({ cols: Math.min(length, max), rows: Math.ceil(length / Math.min(length, max)) }) }, []);
const group = (direction: ContentLayout['direction'], boxes: Fake[], props: LayoutProps = {}, more: Partial<ContentLayout> = {}) =>
  new Fake(props, { content: { direction, ...more } }, boxes);
const floating = (cols: number, rows: number, props: LayoutProps = {}, boxes: Fake[] = []) =>
  new Fake(props, { floating: true, measure: () => ({ cols, rows }), content: { direction: 'stack' } }, boxes);
const lay = (cols: number, rows: number, ...boxes: Fake[]) => {
  const root = group('stack', boxes);
  layoutTree(root, cols, rows);
  return root;
};

const open = (min = 0, max = Infinity) => ({ size: null, min, max });

describe('distribute', () => {
  it('gives odd cells to the first', () => {
    expect(distribute([open(), open(), open()], 11)).toEqual([4, 4, 3]);
  });
  it('keeps to the minimums and maximums', () => {
    expect(distribute([open(8), open(), open(0, 2)], 12)).toEqual([8, 2, 2]);
  });
  it('gives zeros without room', () => {
    expect(distribute([{ size: 9, min: 0, max: 0 }, open(), open()], 5)).toEqual([9, 0, 0]);
  });
});

it('intersect gives an empty rectangle when they are apart', () => {
  expect(intersect({ x: 0, y: 0, cols: 3, rows: 3 }, { x: 5, y: 1, cols: 3, rows: 9 })).toEqual({ x: 5, y: 1, cols: 0, rows: 2 });
});

describe('layoutTree', () => {
  it('settles widths before the heights of wrapped text', () => {
    const text = wrapping(45);
    const bar = leaf(1, 1, { width: 'fill' });
    const column = group('column', [text, bar], { at: 'bottom-left', width: 30 }, { gap: 1 });
    lay(40, 10, column);
    expect(column.at).toEqual([0, 6, 30, 4]);
    expect(text.at).toEqual([0, 6, 30, 2]);
    expect(bar.at).toEqual([0, 9, 30, 1]);
  });

  it('shares a row', () => {
    const parts = [
      leaf(1, 1, { width: 5 }), leaf(1, 1, { width: 'fill' }), leaf(1, 1, { width: 'fill', maxWidth: 4 }), leaf(1, 1, { width: '25%' }),
    ];
    lay(40, 10, group('row', parts, { width: '100%' }, { gap: 1 }));
    expect(parts.map((part) => part.rect.cols)).toEqual([5, 18, 4, 10]);
    expect(parts.map((part) => part.rect.x)).toEqual([0, 6, 25, 30]);
  });

  it('counts fill as fit in a parent that fits', () => {
    const row = group('row', [leaf(6, 1, { width: 'fill' }), leaf(4, 1)], {}, {
      gap: 1, insets: { top: 1, right: 1, bottom: 1, left: 1 },
    });
    lay(40, 10, row);
    expect(row.at).toEqual([0, 0, 13, 3]);
  });

  it('cuts off what is too tall', () => {
    const parts = [leaf(1, 7), leaf(1, 6), leaf(1, 1)];
    lay(40, 10, group('column', parts));
    expect(parts.map((part) => part.rect.rows)).toEqual([7, 3, 0]);
  });

  it('scrolls to the end with Infinity', () => {
    const lines = Array.from({ length: 6 }, () => leaf(4, 1));
    const box = group('column', lines, { height: 3 }, { scroll: { y: Infinity } });
    lay(40, 10, box);
    expect(box.content).toEqual({ rect: { x: 0, y: 0, cols: 4, rows: 3 }, size: { cols: 4, rows: 6 }, scroll: { x: 0, y: 3 } });
    expect(lines.map((line) => line.rect.y)).toEqual([-3, -2, -1, 0, 1, 2]);
    expect(lines.map((line) => line.clip.rows)).toEqual([0, 0, 0, 1, 1, 1]);
  });

  it.each<[Anchor, number, number]>([
    ['top-left', 2, 1], ['top', 10, 1], ['top-right', 14, 1],
    ['left', 2, 5], ['center', 10, 5], ['right', 14, 5],
    ['bottom-left', 2, 7], ['bottom', 10, 7], ['bottom-right', 14, 7],
  ])('anchors at %s with an offset inwards', (at, x, y) => {
    const box = leaf(4, 2, { at, x: 2, y: 1 });
    lay(20, 10, box);
    expect(box.at).toEqual([x, y, 4, 2]);
  });

  it('places floating boxes on the screen, wherever they are', () => {
    const inner = floating(4, 2);
    const centred = floating(10, 4, {}, [inner]);
    const outside = floating(4, 2, { x: 90, y: -5 });
    const huge = floating(50, 30);
    lay(20, 10, group('column', [centred, outside, huge], { at: 'bottom-right', width: 1, height: 1 }));
    expect(centred.at).toEqual([5, 3, 10, 4]);
    expect(inner.at).toEqual([8, 4, 4, 2]);
    expect(outside.at).toEqual([16, 0, 4, 2]);
    expect([huge.rect.x, huge.rect.y]).toEqual([0, 0]);
    expect(inner.shown).toBe(true);
  });

  it('justifies and aligns', () => {
    const at = (justify: 'start' | 'center' | 'end') => {
      const child = leaf(2, 1);
      const other = leaf(2, 1, { alignSelf: 'end' });
      const wide = leaf(2, 1, { alignSelf: 'stretch' });
      lay(40, 10, group('column', [child, other, wide], { width: 9, height: 8 }, { justify, align: 'center' }));
      return [child.at, other.at, wide.at];
    };
    expect(at('start')).toEqual([[3, 0, 2, 1], [7, 1, 2, 1], [0, 2, 9, 1]]);
    expect(at('center').map((r) => r[1])).toEqual([2, 3, 4]);
    expect(at('end').map((r) => r[1])).toEqual([5, 6, 7]);
  });

  it('lays hidden content out without showing it', () => {
    const child = leaf(3, 1);
    const float = floating(2, 2);
    const box = group('column', [child, float], {}, { hidden: true });
    lay(20, 10, box);
    expect(box.at).toEqual([0, 0, 3, 1]);
    expect([box.shown, child.shown, float.shown]).toEqual([true, false, false]);
  });

  it('does not clip a box with its own layer', () => {
    const own = new Fake({ width: 8, height: 1 }, { ownLayer: true }, []);
    const cut = leaf(8, 1, { width: 8 });
    lay(20, 10, group('column', [own, cut], { width: 5 }));
    expect([own.clip.cols, cut.clip.cols]).toEqual([8, 5]);
  });
});

describe('placeFloat', () => {
  const placed = (placeFloat: FakeOptions['placeFloat'], boxes: Fake[], props: LayoutProps = {}) =>
    new Fake(props, { floating: true, placeFloat, content: { direction: 'column', insets: { top: 1 } } }, boxes);

  it('gets the size and the screen; null keeps the anchor', () => {
    const asked: Extent[] = [];
    const box = placed((size, screen) => {
      asked.push(size, screen);
      return null;
    }, [leaf(4, 2)], { at: 'bottom-right' });
    lay(20, 10, box);
    expect(asked).toEqual([{ cols: 4, rows: 3 }, { cols: 20, rows: 10 }]);
    expect(box.at).toEqual([16, 7, 4, 3]);
  });

  it('is kept on screen, in whole cells', () => {
    const box = placed(() => ({ x: 99, y: -3 }), [leaf(4, 2)]);
    lay(20, 10, box);
    expect(box.at).toEqual([16, 0, 4, 3]);
    const fraction = placed(() => ({ x: 2.7, y: 1.2 }), [leaf(4, 2)]);
    lay(20, 10, fraction);
    expect(fraction.at).toEqual([2, 1, 4, 3]);
  });

  it('lays the inside out again for another size', () => {
    const text = wrapping(12);
    const box = placed(() => ({ x: 1, y: 1, cols: 6 }), [text], { width: 4 });
    lay(20, 10, box);
    expect(box.at).toEqual([1, 1, 6, 3]);
    expect(text.at).toEqual([1, 2, 6, 2]);

    const rest = leaf(1, 1, { height: 'fill' });
    const tall = placed(() => ({ x: 0, y: 0, rows: 8 }), [leaf(3, 2), rest, floating(2, 2, { at: 'top-left' })]);
    lay(20, 10, tall);
    expect(tall.at).toEqual([0, 0, 3, 8]);
    expect(rest.at).toEqual([0, 3, 1, 5]);
  });
});

describe('boxes without content', () => {
  it('lay what is in them over themselves', () => {
    const [flow, placed, float] = [leaf(6, 2), leaf(2, 1, { at: 'bottom-right' }), floating(5, 2, { x: 1, y: 7 })];
    const owner = new Fake({ x: 3, y: 2 }, { measure: () => ({ cols: 4, rows: 3 }) }, [flow, placed, float]);
    const plain = new Fake({ y: 6 }, { measure: () => ({ cols: 4, rows: 3 }) }, []);
    lay(20, 10, owner, plain);
    expect(owner.at).toEqual([3, 2, 6, 3]);
    expect([flow.at, placed.at, float.at]).toEqual([[3, 2, 6, 2], [7, 4, 2, 1], [1, 7, 5, 2]]);
    expect(owner.content?.size).toEqual({ cols: 6, rows: 2 });
    expect([plain.at, plain.content]).toEqual([[0, 6, 4, 3], null]);
  });
});

it('places late boxes after all others, and those inside them after that', () => {
  const order: string[] = [];
  const float = (name: string, late: boolean, boxes: Fake[] = []) =>
    new Fake({}, {
      floating: true, late, measure: () => ({ cols: 2, rows: 1 }),
      placeFloat: () => {
        order.push(name);
        return null;
      },
    }, boxes);
  lay(20, 10, float('window', false, [float('popup', true, [float('submenu', true), float('odd', false)])]), float('last', false));
  expect(order).toEqual(['window', 'last', 'popup', 'odd', 'submenu']);
});

it('what is kept for a low claim never pushes the others out', () => {
  const heights = (child: Fake) => {
    const make = (rows: number, more: FakeOptions, props: LayoutProps = {}) => new Fake(props, { measure: () => ({ cols: 5, rows }), ...more }, []);
    const boxes = [
      make(10, { claim: -1, keep: 3 }), child, make(1, {}, { height: 'fill', minHeight: 2 }), make(1, { claim: 1 }),
    ];
    layoutTree(new Fake({}, { content: { direction: 'column', gap: 1 } }, boxes), 20, 10);
    return boxes.map(({ rect }) => rect.rows);
  };
  expect(heights(leaf(5, 4))).toEqual([3, 1, 2, 1]);
  expect(heights(leaf(5, 4, { height: 4 }))).toEqual([0, 4, 2, 1]);
});
