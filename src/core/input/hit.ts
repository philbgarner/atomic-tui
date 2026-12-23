import type { Layer, LayerStack } from '../buffer/layers';
import type { CellRect } from '../effects/attachments';
import type { UiNode } from '../ui/node';
import type { Ui } from '../ui/ui';

export interface UiHit {
  layer: Layer;
  /** Null for a solid cell that no control drew: a host's own layer, or the temporary frame of an opening window. */
  node: UiNode | null;
}

/** What the UI has at a grid cell, or null when it belongs to what is below. */
export function hitUi(layers: LayerStack, ui: Pick<Ui, 'nodeAt'>, col: number, row: number): UiHit | null {
  for (let i = layers.layers.length - 1; i >= 0; i--) {
    const layer = layers.layers[i];
    if (!layer.visible || layer.opacity === 0) continue;
    const x = col - layer.x;
    const y = row - layer.y;
    const node = ui.nodeAt(layer, x, y);
    if (node || layer.buffer.isSolid(x, y)) return { layer, node };
  }
  return null;
}

/** Where a node is on the grid now, also while an animation has its layer elsewhere. */
export function nodeOrigin(node: UiNode): { x: number; y: number } {
  const { layer, rect } = node;
  if (!layer) return { x: rect.x, y: rect.y };
  let owner = node;
  while (owner.parent?.layer === layer) owner = owner.parent;
  return { x: layer.x + rect.x - owner.rect.x, y: layer.y + rect.y - owner.rect.y };
}

/** The cells it covers on the grid now, not clipped. */
export function nodeArea(node: UiNode): CellRect {
  return { ...nodeOrigin(node), cols: node.rect.cols, rows: node.rect.rows };
}

/** Whether `node` is `ancestor` or somewhere inside it. */
export function isWithin(node: UiNode | null, ancestor: UiNode): boolean {
  for (let current = node; current; current = current.parent) if (current === ancestor) return true;
  return false;
}

/** Whether `node` is `ancestor`, or inside it and not in a floating control in between. */
export function isInFlow(node: UiNode | null, ancestor: UiNode): boolean {
  for (let current = node; current; current = current.parent) {
    if (current === ancestor) return true;
    if (current.def.layer !== undefined) return false;
  }
  return false;
}
