import { Weight } from 'lucide-preact'
import type { Equivalent } from '../lib/equivalents'

/** "That's the weight of 156 Oscar statuettes" + the fact behind it. */
export function EquivalentNote({ e, lead = "That's the weight of" }: { e: Equivalent; lead?: string }) {
  return (
    <p class="equiv">
      <Weight size={20} class="equiv-icon" aria-hidden="true" />
      <span>
        <span class="equiv-lead">{lead}</span> <strong class="equiv-text">{e.text}</strong>
        <span class="equiv-about">{e.thing.about}</span>
      </span>
    </p>
  )
}
