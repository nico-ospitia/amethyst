import { Body3D } from '../components/body3d'
import { bodyOn, EquipmentRow, fmtLeft, fmtSince, groupName, muscleTip, readyGroups, recoveringGroups, Suggestions, useBodyNow } from '../components/body-state-ui'
import { InfoHeading, TopBar } from '../components/ui'
import { lookOf } from '../lib/avatar'
import { listAnd, tr } from '../lib/i18n'
import { settings, updateSettings } from '../lib/state'

const NO_WORK = new Map<string, number>()

/**
 * How the body is doing now: the avatar with the muscles still recovering in red (and swollen), the ones left alone
 * for a week or more thinner; which groups are ready and when the rest will be; and exercises to do next.
 */
export function BodyScreen() {
  const st = settings.value
  const { state, groups, looks } = useBodyNow()
  if (!bodyOn.value)
    return (
      <div>
        <TopBar large back title={tr('Body status')} />
        <div class="page">
          <section class="card">
            <p>{tr('Body status is turned off.')}</p>
            <button class="btn btn-primary btn-sm" onClick={() => updateSettings({ bodyState: true })}>
              {tr('Turn on')}
            </button>
          </section>
        </div>
      </div>
    )
  const ready = readyGroups(groups)
  const recovering = recoveringGroups(groups)
  const thinOn = st.bodyThin !== false
  const red = recovering.filter((g) => !g.minor).map((g) => groupName(g.key))
  const thin = ready.filter((g) => g.status === 'due').map((g) => groupName(g.key))
  const label = [
    red.length ? tr('Body with {muscles} in red, still recovering', { muscles: listAnd(red) }) : tr('Body with every muscle rested'),
    thinOn && thin.length ? tr('{muscles} thinner, 7+ days without training', { muscles: listAnd(thin) }) : '',
  ]
    .filter(Boolean)
    .join('. ')
  return (
    <div>
      <TopBar large back title={tr('Body status')} />
      <div class="page">
        <section class="card body-hero">
          <Body3D work={NO_WORK} look={lookOf(st)} looks={looks} label={label} tip={muscleTip} />
          <ul class="body-legend" aria-label={tr('Legend')}>
            <li>
              <i class="dot dot-red" aria-hidden="true" /> {tr('Red and swollen: recovering')}
            </li>
            <li>
              <i class="dot dot-ready" aria-hidden="true" /> {tr('Normal: ready to train')}
            </li>
            {thinOn && (
              <li>
                <i class="dot dot-thin" aria-hidden="true" /> {tr('Thinner: 7+ days without training')}
              </li>
            )}
          </ul>
          {state.first == null && <p class="muted small-text">{tr('Log a workout and the body shows what it trained.')}</p>}
        </section>

        <section class="card">
          <h2>{tr('Ready to train')}</h2>
          {ready.length ? (
            <ul class="group-list">
              {ready.map((g) => (
                <li key={g.key} class={g.status === 'due' ? 'due' : ''}>
                  <i class={`dot ${g.status === 'due' ? 'dot-thin' : 'dot-ready'}`} aria-hidden="true" />
                  <span class="grow">{groupName(g.key)}</span>
                  <span class="group-when">{state.first == null ? '' : fmtSince(g)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p class="muted small-text">{tr('Everything is still recovering. Rest, or train lightly.')}</p>
          )}
        </section>

        {recovering.length > 0 && (
          <section class="card">
            <h2>{tr('Recovering')}</h2>
            <ul class="group-list">
              {recovering.map((g) => (
                <li key={g.key} class={g.minor ? 'minor' : ''}>
                  <i class="dot dot-red" aria-hidden="true" />
                  <span class="grow">{groupName(g.key)}</span>
                  <span class="recover-bar" aria-hidden="true">
                    <span style={{ width: `${Math.max(6, Math.min(100, (g.hoursLeft / 72) * 100))}%` }} />
                  </span>
                  <span class="group-when tnum">{tr('ready in {time}', { time: fmtLeft(g.hoursLeft) })}</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section class="card">
          <InfoHeading title={tr('Suggested exercises')}>
            {tr('For the rested muscles you trained least lately. The ones that work several of them come first.')}
          </InfoHeading>
          <Suggestions groups={groups} />
          <EquipmentRow />
        </section>

        <p class="muted small-text body-note">
          {tr(
            'An estimate from your sets and how hard they were: about 2 days after a usual session, 3 or more after a long or very hard one. How you feel counts more.',
          )}
        </p>
      </div>
    </div>
  )
}
