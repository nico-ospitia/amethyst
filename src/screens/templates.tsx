import { Library } from '../components/library'
import { TopBar } from '../components/ui'
import { tr } from '../lib/i18n'

/** The library of routines on a page of its own, for a workout or a routine with nothing in it yet. */
export function TemplatesScreen() {
  return (
    <div>
      <TopBar back title={tr('Routine library')} />
      <div class="page">
        <Library />
      </div>
    </div>
  )
}
