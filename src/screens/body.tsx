import { useEffect, useState } from 'preact/hooks'
import { AheadSlider, whenAhead } from '../components/ahead'
import { Body3D } from '../components/body3d'
import { bodyOn, EquipmentRow, fmtLeft, fmtSince, groupName, muscleTip, readyGroups, recoveringGroups, Suggestions, useBodyIn, useBodyNow } from '../components/body-state-ui'
import { InfoHeading, TopBar } from '../components/ui'
import { lookOf } from '../lib/avatar'
import { listAnd, tr } from '../lib/i18n'
import { settings, updateSettings } from '../lib/state'

const NO_WORK = new Map<string, number>()

/**
 * How the body is doing now: the avatar with the muscles still recovering in red (and swollen), the ones left alone
 * for a week or more thinner (or fatter); which groups are ready and when the rest will be; and exercises to do next.
 * The slider under the body moves all of it up to three days ahead.
 */
export function BodyScreen() {
  const st = settings.value
  const now = useBodyNow()
  const [ahead, setAhead] = useState(0)
  const { state, groups, looks } = useBodyIn(ahead)
  // the suggestions wait for the finger: they're picked from every exercise
  const [settled, settle] = useState(groups)
  useEffect(() => {
    const t = setTimeout(() => settle(groups), ahead ? 200 : 0)
    return () => clearTimeout(t)
  }, [groups])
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
  const idleOn = st.bodyThin !== false
  const red = recovering.filter((g) => !g.minor).map((g) => groupName(g.key))
  const due = ready.filter((g) => g.status === 'due').map((g) => groupName(g.key))
  const label = [
    red.length ? tr('Body with {muscles} in red, still recovering', { muscles: listAnd(red) }) : tr('Body with every muscle rested'),
    idleOn && due.length
      ? looks.fat
        ? tr('{muscles} fatter, 7+ days without training', { muscles: listAnd(due) })
        : tr('{muscles} thinner, 7+ days without training', { muscles: listAnd(due) })
      : '',
  ]
    .filter(Boolean)
    .join('. ')
  const when = ahead ? <span class="muted small-text">{whenAhead(ahead, now.state.now)}</span> : null
  return (
    <div>
      <TopBar large back title={tr('Body status')} />
      <div class="page">
        <section class="card body-hero">
          <Body3D work={NO_WORK} look={lookOf(st)} looks={looks} label={label} tip={muscleTip} />
          {recoveringGroups(now.groups).length > 0 && <AheadSlider hours={ahead} onHours={setAhead} now={now.state.now} groups={now.groups} />}
          <ul class="body-legend" aria-label={tr('Legend')}>
            <li>
              <i class="dot dot-red" aria-hidden="true" /> {tr('Red and swollen: recovering')}
            </li>
            <li>
              <i class="dot dot-ready" aria-hidden="true" /> {tr('Normal: ready to train')}
            </li>
            {idleOn && (
              <li>
                <i class="dot dot-idle" aria-hidden="true" /> {looks.fat ? tr('Fatter: 7+ days without training') : tr('Thinner: 7+ days without training')}
              </li>
            )}
          </ul>
          {state.first == null && <p class="muted small-text">{tr('Log a workout and the body shows what it trained.')}</p>}
        </section>

        <section class="card">
          <div class="row-between">
            <h2>{tr('Ready to train')}</h2>
            {when}
          </div>
          {ready.length ? (
            <ul class="group-list">
              {ready.map((g) => (
                <li key={g.key} class={g.status === 'due' ? 'due' : ''}>
                  <i class={`dot ${g.status === 'due' ? 'dot-idle' : 'dot-ready'}`} aria-hidden="true" />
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
            <div class="row-between">
              <h2>{tr('Recovering')}</h2>
              {when}
            </div>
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
          {when}
          <Suggestions groups={settled} />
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
