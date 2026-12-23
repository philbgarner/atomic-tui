import type { ControlDef, NodeProps } from './control';
import { createNode, type UiNode } from './node';

/** What one part of a control should be. */
export interface PartSpec {
  readonly key: string;
  readonly def: ControlDef;
  readonly props: object;
}

/** The parts each control has now, by key. */
const kept = new WeakMap<UiNode, ReadonlyMap<string, { readonly def: ControlDef; readonly node: UiNode }>>();

/** Describe a part for `keepParts`. */
export function part<P extends object, S, St extends object>(
  key: string,
  def: ControlDef<P, S, St>,
  props: NodeProps<P, St>,
): PartSpec {
  return { key, def, props };
}

/** The nodes for a control's `parts`: a part with the same key and definition as last time is updated, not made again. */
export function keepParts(owner: UiNode, specs: readonly PartSpec[]): UiNode[] {
  const keys = new Set<string>();
  for (const { key } of specs) {
    if (keys.has(key)) throw new Error(`Control "${owner.def.name}" has two parts with the key "${key}".`);
    keys.add(key);
  }
  const old = kept.get(owner);
  const next = new Map(
    specs.map(({ key, def, props }) => {
      const found = old?.get(key);
      if (found?.def !== def) return [key, { def, node: createNode(def, props) }];
      found.node.update(props);
      return [key, found];
    }),
  );
  kept.set(owner, next);
  return [...next.values()].map(({ node }) => node);
}

/** The part with this key from the last `keepParts`. */
export function keptPart(owner: UiNode, key: string): UiNode | null {
  return kept.get(owner)?.get(key)?.node ?? null;
}
