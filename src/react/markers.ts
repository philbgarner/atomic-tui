import type { UiNode } from '../core/index';

/** Keeps a tree of nodes in the order of the elements that stand for them. */
export interface MarkerTree {
  /** Returns a function that takes it out again; harmless after `destroy`. */
  register(element: Element, node: UiNode): () => void;
  /** Bring the nodes in step with the elements. Does nothing when nothing changed. */
  sync(): void;
  destroy(): void;
}

/**
 * React keeps the elements in order, and this reads the order back. `onChange` is called when `sync` has work to do: on
 * registering, and when elements move, which runs no React effects at all.
 */
export function createMarkerTree(container: Element, root: UiNode, onChange: () => void): MarkerTree {
  const nodes = new Map<Element, UiNode>();
  let dirty = false;
  let destroyed = false;
  let warned = false;

  const changed = (): void => {
    if (destroyed) return;
    dirty = true;
    onChange();
  };
  const observer = new MutationObserver(changed);
  observer.observe(container, { childList: true, subtree: true });

  const checkText = (child: ChildNode): void => {
    if (warned || child.nodeType !== Node.TEXT_NODE || !child.textContent?.trim()) return;
    warned = true;
    console.warn(`atomic-tui: "${child.textContent.trim()}" is not shown. Text must be inside <Text>.`);
  };

  return {
    register(element, node) {
      nodes.set(element, node);
      changed();
      return () => {
        // Not when the element has been given to another node meanwhile.
        if (nodes.get(element) !== node) return;
        nodes.delete(element);
        changed();
      };
    },
    sync() {
      if (destroyed) return;
      if (observer.takeRecords().length > 0) dirty = true;
      if (!dirty) return;
      dirty = false;
      // Parents come before their children, so a node never joins one that is still inside it.
      const found = new Map<UiNode, UiNode[]>([[root, []]]);
      const walk = (parent: ParentNode, owner: UiNode): void => {
        for (const child of parent.childNodes) {
          checkText(child);
          if (!(child instanceof Element)) continue;
          const node = nodes.get(child);
          if (node) {
            found.get(owner)!.push(node);
            found.set(node, []);
          }
          walk(child, node ?? owner);
        }
      };
      walk(container, root);
      for (const [node, children] of found) node.setChildren(children);
    },
    destroy() {
      destroyed = true;
      observer.disconnect();
      nodes.clear();
    },
  };
}
