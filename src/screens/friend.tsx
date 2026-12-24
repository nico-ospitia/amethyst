import { Ellipsis, EyeOff, LoaderCircle, Save, Trophy, UserMinus, Users } from 'lucide-preact'
import { useEffect, useMemo, useState } from 'preact/hooks'
import { MuscleMap } from '../components/body-map'
import { Body3D } from '../components/body3d'
import { FriendWorkoutCard, MyReaction } from '../components/friends-ui'
import { SaveRoutine } from '../components/routine-ui'
import { TeamCard } from '../components/team'
import { startCopy, TaggedCard, withWho } from '../components/together'
import { confirm, Empty, openMenu, toast, TopBar } from '../components/ui'
import { ExerciseCards, RecordsCard } from '../components/workout-parts'
import { lookOf } from '../lib/avatar'
import { evenWork, NORMAL_BUILD } from '../lib/body3d'
import { exById, exName, label, MUSCLE_LABEL } from '../lib/exercises'
import { asSession, bestSets, type Mark, type Person, sharedEx, theirRoutine, thisWeek, workoutKey } from '../lib/friend-data'
import { friends, friendsErrorText, loadWorkouts, matesAt, mineOf, personFeed, removeFriend, taggedIn, workoutsOf } from '../lib/friends'
import { tr } from '../lib/i18n'
import { fmtSets, muscleWork } from '../lib/muscles'
import { PAIR_LABEL, pairOf } from '../lib/pairs'
import { back, go } from '../lib/router'
import { history, saveCustomExercise, settings } from '../lib/state'
import { asLoad, topSet } from '../lib/stats'
import type { SetEntry } from '../lib/types'
import { compact, kgTo, weightUnit } from '../lib/units'
import { fmtDate, fmtTime, startOfWeek, WEEK_START, workoutName } from '../lib/util'
import { fmtSetShort } from './session'

/** Their avatar, grown where they trained; tap a muscle for its sets. */
function TheirBody({ p, work }: { p: Person; work: Map<string, number> }) {
  const [even] = useState(evenWork)
  return (
    <div class="sum-hero">
      <div class="muscle-map">
        <Body3D
          work={work.size ? work : even}
          amount={work.size ? undefined : NORMAL_BUILD}
          look={p.look}
          label={tr("{name}'s avatar", { name: p.name })}
          tip={(m) => (
            <>
              <strong>{label(MUSCLE_LABEL, m, settings.value.lang)}</strong>
              <span>{(work.get(m) ?? 0) === 1 ? tr('1 set') : tr('{n} sets', { n: fmtSets(work.get(m) ?? 0) })}</span>
            </>
          )}
        />
      </div>
    </div>
  )
}

/** A set as it was shared, in the shape the rest of the app works with. */
const asSet = (m: Mark): SetEntry => ({ id: '', type: 'n', done: true, ...m.set })

/** Their best set of an exercise, next to yours. */
function MarkRow({ m, p, mine }: { m: Mark; p: Person; mine: ReturnType<typeof bestSets> }) {
  const { lang, units: u } = settings.value
  const ex = sharedEx(m, exById.value)
  const pair = pairOf(ex)
  // two dumbbells: both of us in their terms, so the numbers compare
  const k = pair && !m.both ? 2 : 1
  const theirs = asSet(m)
  const best = m.own ? undefined : mine.get(m.ex)
  const yours = best && asLoad(best.set, best.k / k)
  const top = yours && topSet(ex.t, [theirs, yours])
  const tie = yours && topSet(ex.t, [yours, theirs]) !== top
  const inside = (
    <>
      <span class="row-between">
        <strong>
          {exName(ex, lang)}
          {pair && <span class="pair-note"> · {tr(m.both ? PAIR_LABEL[pair].both : PAIR_LABEL[pair].one)}</span>}
        </strong>
        <span class="muted small-text fr-when">{fmtDate(m.at)}</span>
      </span>
      <span class="fr-vs">
        <span class={yours && top === theirs && !tie ? 'better' : ''}>
          {p.name.split(' ')[0]} <b class="tnum">{fmtSetShort(theirs, ex, u, true)}</b>
        </span>
        {yours && (
          <span class={top === yours && !tie ? 'better' : ''}>
            {tr('You')} <b class="tnum">{fmtSetShort(yours, ex, u, true)}</b>
          </span>
        )}
      </span>
    </>
  )
  return exById.value.has(m.ex) && !m.own ? (
    <button class="hist-row" onClick={() => go('exercise', m.ex)}>
      {inside}
    </button>
  ) : (
    <div class="hist-row">{inside}</div>
  )
}

const Gone = () => (
  <>
    <TopBar title={tr('Friends')} back="friends" />
    <Empty title={tr('Not in your friends')} />
  </>
)

/** How many records show at first. */
const FEW = 5

export function FriendScreen({ id }: { id: number }) {
  const p = friends.value.friends.find((x) => x.id === id)
  const [more, setMore] = useState(false)
  const [busy, setBusy] = useState(false)
  const [allMarks, setAllMarks] = useState(false)
  useEffect(() => {
    // without a connection, the ones from the last time are here
    loadWorkouts(id).then(setMore, () => {})
  }, [id])
  const list = useMemo(() => workoutsOf(id), [id, personFeed.value, friends.value.feed])
  const work = useMemo(() => {
    const from = startOfWeek(Date.now(), WEEK_START)
    const out = new Map<string, number>()
    for (const f of list) {
      if (f.w.start < from) break
      const { s, exercises } = asSession(f.w, f.id, exById.value)
      for (const [m, n] of muscleWork([s], exercises)) out.set(m, (out.get(m) ?? 0) + n)
    }
    return out
  }, [list, exById.value])
  const mine = useMemo(() => bestSets(history.value, exById.value), [history.value, exById.value])
  if (!p) return <Gone />

  const week = thisWeek(p.board)
  // first the exercises you both do
  const marks = [...(p.board?.marks ?? [])].sort((a, b) => Number(!b.own && mine.has(b.ex)) - Number(!a.own && mine.has(a.ex)))
  const menu = () =>
    openMenu(
      [
        {
          label: tr('Remove from friends'),
          danger: true,
          icon: <UserMinus size={18} />,
          run: async () => {
            const body = tr("You both stop seeing each other's workouts.")
            if (!(await confirm(tr('Remove {name}?', { name: p.name }), { body, ok: tr('Remove'), danger: true }))) return
            try {
              await removeFriend(p.id)
              toast(tr('{name} is no longer in your friends', { name: p.name }))
              back('friends')
            } catch (e) {
              toast(friendsErrorText(e), 'error')
            }
          },
        },
      ],
      p.name,
    )
  return (
    <div class="summary">
      <TopBar
        large
        back="friends"
        kicker={p.username && `@${p.username}`}
        title={p.name}
        sub={p.since ? tr('In your friends since {date}', { date: fmtDate(p.since) }) : undefined}
        right={
          <button class="icon-btn" aria-label={tr('Options for {name}', { name: p.name })} onClick={menu}>
            <Ellipsis size={22} />
          </button>
        }
      />
      <TheirBody p={p} work={work} />
      <div class="page">
        {!p.sharing ? (
          <Empty title={tr("{name} isn't sharing right now", { name: p.name })} icon={<EyeOff size={32} />} />
        ) : (
          <>
            <div class="sum-stats fr-stats">
              <div class="sum-stat">
                <span>{tr('This week')}</span>
                <b>{week.workouts}</b>
              </div>
              <div class="sum-stat">
                <span>{tr('Sets')}</span>
                <b>{week.sets}</b>
              </div>
              <div class="sum-stat">
                <span>{tr('Streak')}</span>
                <b>
                  {week.streak}
                  <small>{tr('wk')}</small>
                </b>
              </div>
              <div class="sum-stat">
                <span>{tr('Total')}</span>
                <b>{p.board?.total ?? 0}</b>
              </div>
            </div>
            {marks.length > 0 && (
              <section class="card">
                <h2 class="records-head">
                  <Trophy size={18} aria-hidden="true" /> {tr('Records')}
                </h2>
                <ul class="plain-list">
                  {marks.slice(0, allMarks ? undefined : FEW).map((m) => (
                    <li key={`${m.ex}${m.own ? '*' : ''}`}>
                      <MarkRow m={m} p={p} mine={mine} />
                    </li>
                  ))}
                </ul>
                {!allMarks && marks.length > FEW && (
                  <button class="btn btn-text" onClick={() => setAllMarks(true)}>
                    {tr('Show all {n}', { n: marks.length })}
                  </button>
                )}
              </section>
            )}
            <h2 class="fr-latest">{tr('Workouts')}</h2>
            {list.length ? list.map((f) => <FriendWorkoutCard key={workoutKey(f)} f={f} />) : <p class="muted">{tr('Nothing yet: their next workout shows up here.')}</p>}
            {more && (
              <button
                class="btn btn-ghost"
                disabled={busy}
                onClick={async () => {
                  setBusy(true)
                  try {
                    setMore(await loadWorkouts(id, true))
                  } catch (e) {
                    toast(friendsErrorText(e), 'error')
                  }
                  setBusy(false)
                }}
              >
                {busy && <LoaderCircle size={18} class="spin" />} {tr('Show more')}
              </button>
            )}
          </>
        )}
      </div>
    </div>
  )
}

/** One of their workouts, like your own Summary. `id`: person/workout. */
export function FriendWorkoutScreen({ id }: { id: string }) {
  const { lang, units: u } = settings.value
  const person = Number(id.split('/')[0])
  const p = friends.value.friends.find((x) => x.id === person)
  const f = [...workoutsOf(person), ...friends.value.feed, ...friends.value.together.toMe].find((w) => workoutKey(w) === id)
  const [asked, setAsked] = useState(!!f)
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    // opened from nowhere (the app was closed on this page)
    if (!asked) loadWorkouts(person).then(() => setAsked(true), () => setAsked(true))
  }, [])
  const it = useMemo(() => f && asSession(f.w, id, exById.value), [f, exById.value])
  const work = useMemo(() => (it ? muscleWork([it.s], it.exercises) : new Map<string, number>()), [it])
  // what this version of the app doesn't have can't be in a routine
  const left = useMemo(() => (f ? theirRoutine(f.w, '', exById.value).left : []), [f, exById.value])
  if (!p) return <Gone />
  if (!f || !it)
    return (
      <>
        <TopBar title={p.name} back="friends" />
        {asked && <Empty title={tr('Workout not found')}>{tr('It may have been deleted.')}</Empty>}
      </>
    )
  // you were at it: there's a copy to make, unless you have it already
  const asks = taggedIn.value.find((t) => workoutKey(t) === id)
  const there = friends.value.together.toMe.some((t) => workoutKey(t) === id) && !mineOf(f).done
  const recs = it.s.entries.flatMap((e) => e.sets.filter((x) => it.records.has(x.id)).map((x) => ({ ex: it.exercises.get(e.ex)!, x, kinds: it.records.get(x.id)! })))
  const mins = Math.round((f.w.end - f.w.start) / 60_000)
  const mates = matesAt(f)
  return (
    <div class="summary">
      <TopBar large back="friends" kicker={p.name} title={workoutName(f.w.name)} sub={`${fmtDate(f.w.start)} · ${fmtTime(f.w.start)}`} />
      {work.size > 0 && <TheirBody p={p} work={work} />}
      <div class="page">
        <div class="sum-stats">
          <div class="sum-stat">
            <span>{tr('Duration')}</span>
            <b>
              {mins < 60 ? mins : `${Math.floor(mins / 60)}:${String(mins % 60).padStart(2, '0')}`}
              <small>{mins < 60 ? 'min' : 'h'}</small>
            </b>
          </div>
          <div class="sum-stat">
            <span>{tr('Sets')}</span>
            <b>{f.w.sets}</b>
          </div>
          <div class="sum-stat">
            <span>{tr('Volume')}</span>
            <b>
              {compact(kgTo(f.w.volume, u))}
              <small>{weightUnit(u)}</small>
            </b>
          </div>
          <div class={`sum-stat ${recs.length ? 'rec' : ''}`}>
            <span>{tr('Records')}</span>
            <b>{recs.length}</b>
          </div>
        </div>
        {mates.length > 0 && <TeamCard looks={[p.look, ...mates.flatMap((m) => (m.me ? [lookOf(settings.value)] : m.p ? [m.p.look] : []))]} work={work} who={withWho(mates)} />}
        {asks && <TaggedCard t={asks} />}
        <MyReaction f={f} />
        {recs.length > 0 && <RecordsCard recs={recs} />}
        <ExerciseCards s={it.s} records={it.records} exOf={(x) => it.exercises.get(x)!} opens={(x) => exById.value.has(x)}>
          {left.length < f.w.entries.length && (
            <button class="btn btn-ghost wide" onClick={() => setSaving(true)}>
              <Save size={18} /> {tr('Save as routine')}
            </button>
          )}
          {there && !asks && (
            <button class="btn btn-ghost wide" onClick={() => void startCopy(f)}>
              <Users size={18} /> {tr('Copy it to mine')}
            </button>
          )}
        </ExerciseCards>
        {work.size > 0 && (
          <section class="card">
            <h2>{tr('Muscles worked')}</h2>
            <MuscleMap work={work} lang={lang} body={false} />
          </section>
        )}
      </div>
      <SaveRoutine
        open={saving}
        onClose={() => setSaving(false)}
        name={`${workoutName(f.w.name)} (${p.name})`}
        hint={left.length ? tr('Without {list}: that needs a newer version of the app.', { list: left.map((x) => exName(x, lang)).join(', ') }) : undefined}
        make={async (name) => {
          const { routine, made } = theirRoutine(f.w, name, exById.value)
          for (const x of made) await saveCustomExercise(x)
          return routine
        }}
      />
    </div>
  )
}
