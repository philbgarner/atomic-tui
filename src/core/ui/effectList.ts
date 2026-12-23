import type { EffectHandle } from '../effects/attachments';
import type { EffectDef, EffectParams } from '../effects/effect';
import { mergeDefined } from '../theme/theme';
import type { EffectUse } from './control';

export interface ActiveEffect {
  readonly def: EffectDef;
  readonly handle: EffectHandle;
}

/**
 * Bring a list of effects in step with what is wanted, and return the new list. When it throws, `active` still holds:
 * the new effects are added before the old ones go.
 */
export function syncEffects(
  active: readonly ActiveEffect[],
  wanted: readonly EffectUse[],
  add: (def: EffectDef, params: EffectParams) => EffectHandle,
): ActiveEffect[] {
  const uses = wanted.map((use) => {
    const { effect: def, params, enabled = true } = 'effect' in use ? use : { effect: use };
    // From the defaults, so that a setting left out goes back to its own.
    return { def, params: mergeDefined<EffectParams>(def.params ?? {}, params), enabled };
  });

  if (uses.length === active.length && uses.every(({ def }, i) => def === active[i].def)) {
    uses.forEach(({ params, enabled }, i) => {
      active[i].handle.set(params);
      active[i].handle.enabled = enabled;
    });
    return active as ActiveEffect[];
  }

  const added: ActiveEffect[] = [];
  try {
    for (const { def, params, enabled } of uses) {
      const handle = add(def, params);
      added.push({ def, handle });
      handle.enabled = enabled;
    }
  } catch (error) {
    for (const { handle } of added) handle.remove();
    throw error;
  }
  for (const { handle } of active) handle.remove();
  return added;
}
