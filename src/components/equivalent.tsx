import type { Equivalent } from '../lib/equivalents'
import { tr } from '../lib/i18n'
import { ThingIcon } from './things'

/** "That's the weight of 156 Oscar statuettes" + the fact behind it. The Summary shows it on a scale (balance.tsx). */
export function EquivalentNote({ e, lead = tr("That's the weight of") }: { e: Equivalent; lead?: string }) {
  return (
    <p class="equiv">
      <ThingIcon id={e.thing.id} class="equiv-icon" />
      <span>
        <span class="equiv-lead">{lead}</span> <strong class="equiv-text">{e.text}</strong>
        <span class="equiv-about">{e.about}</span>
      </span>
    </p>
  )
}
