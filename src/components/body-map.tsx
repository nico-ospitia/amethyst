import { useState } from 'preact/hooks'
import { label, MUSCLE_LABEL } from '../lib/exercises'
import { fmtSets, MUSCLE_ORDER, muscleLevel } from '../lib/muscles'
import type { Settings } from '../lib/types'

/*
 * Front and back of a body, one path per muscle. Only the right half is drawn; the left half is the
 * mirror image. Coordinates: each figure is 200 × 446, the back figure sits 220 to the right.
 */
type Shape = [view: 'f' | 'b', muscle: string, d: string, mirror?: false]

const SILHOUETTE =
  'M99,4 C111,4 117,13 117,27 C117,38 113,46 108,50 L108,60 C114,66 124,69 134,71 C146,73 155,80 157,92 C159,104 159,116 160,128 C161,148 162,164 163,180 C167,196 170,214 169,232 C168,240 167,246 167,250 C171,256 172,268 170,280 C168,288 164,292 160,291 C156,290 154,284 153,276 C152,268 153,258 155,250 C153,232 149,214 145,196 C143,190 143,186 143,182 C141,164 140,146 139,130 C140,150 140,172 135,200 C134,206 134,212 136,220 C140,228 144,238 146,250 C149,264 150,286 148,306 C146,322 143,336 141,348 C140,354 140,360 141,368 C142,380 142,394 139,406 C137,414 135,420 134,426 C138,430 141,434 140,438 C139,442 134,443 128,443 L121,443 C118,441 117,436 118,430 C118,428 119,426 119,424 C115,414 112,402 111,390 C110,378 110,368 111,360 C110,354 110,348 109,342 C106,322 104,300 103,284 C102,276 101,270 99,266 Z'
const SHAPES: Shape[] = [
  ['f', 'neck', 'M92,48 C93,54 93,60 91,66 L109,66 C107,60 107,54 108,48 Z', false],
  ['f', 'traps', 'M108,58 C112,64 120,68 132,70 C140,71 146,73 148,76 L124,79 C116,77 110,72 107,66 Z'],
  ['f', 'front delts', 'M124,79 C132,75 141,74 147,76 C147,90 145,106 141,121 L137,119 C135,106 131,92 124,82 Z'],
  ['f', 'side delts', 'M147,76 C153,79 157,87 157,97 C157,107 153,116 146,124 L141,121 C145,106 147,90 147,76 Z'],
  ['f', 'chest', 'M100,79 L124,79 C131,88 135,100 136,110 L137,119 C131,126 121,131 111,131 C105,131 101,129 100,126 Z'],
  ['f', 'biceps', 'M141,127 C147,124 155,125 158,132 C160,146 160,162 156,176 C152,181 147,181 144,177 C141,162 140,144 141,127 Z'],
  ['f', 'forearms', 'M144,184 C150,181 160,181 164,188 C168,204 169,226 166,246 L156,248 C152,228 147,206 144,184 Z'],
  ['f', 'abdominals', 'M100,134 L115,133 C117,140 117,147 116,153 L100,154 Z'],
  ['f', 'abdominals', 'M100,154 L116,153 C117,161 117,169 116,177 L100,178 Z'],
  ['f', 'abdominals', 'M100,178 L116,177 C117,185 117,193 116,201 L100,202 Z'],
  ['f', 'abdominals', 'M100,202 L116,201 C116,214 112,228 106,240 L100,242 Z'],
  ['f', 'obliques', 'M116,133 C124,132 132,130 138,128 C140,148 139,170 136,190 C134,206 131,218 126,228 C121,234 113,238 106,240 C112,228 116,214 116,201 Z'],
  ['f', 'hip flexors', 'M106,242 C114,238 122,234 128,230 C130,240 128,252 122,262 C116,256 110,250 106,244 Z'],
  ['f', 'abductors', 'M130,230 C138,230 144,236 146,246 C147,256 146,266 144,274 C140,266 135,256 131,246 C130,240 130,235 130,230 Z'],
  ['f', 'quadriceps', 'M118,262 C122,254 128,250 132,250 C136,270 136,300 132,330 C130,338 126,340 122,338 C118,316 116,288 118,262 Z'],
  ['f', 'quadriceps', 'M134,262 C139,266 144,272 146,282 C149,302 146,322 140,338 C136,342 133,342 132,340 C136,312 137,288 134,262 Z'],
  ['f', 'quadriceps', 'M110,304 C114,300 118,306 121,316 C123,326 123,336 120,342 C114,344 110,340 108,332 C107,322 107,312 110,304 Z'],
  ['f', 'adductors', 'M102,264 C106,262 112,262 117,268 C117,284 116,298 112,308 C109,312 106,316 104,318 C102,300 101,282 102,264 Z'],
  ['f', 'shins', 'M127,366 C133,362 138,368 139,380 C140,396 136,412 132,424 L127,424 C126,406 125,386 127,366 Z'],
  ['f', 'calves', 'M112,366 C118,362 123,370 124,384 C125,398 122,410 118,416 C114,406 111,392 111,380 C111,374 111,369 112,366 Z'],
  ['b', 'traps', 'M100,48 C103,54 106,60 110,64 C118,68 132,70 147,75 C140,80 130,86 122,92 C114,100 109,112 106,126 C104,138 102,150 100,160 Z'],
  ['b', 'rear delts', 'M128,82 C136,76 146,76 151,82 C154,90 153,102 149,113 C146,119 142,123 139,125 C137,112 134,100 128,90 C126,87 126,84 128,82 Z'],
  ['b', 'side delts', 'M151,82 C156,88 158,97 157,107 C156,115 152,121 146,125 L139,125 C143,121 146,119 149,113 C153,102 154,90 151,82 Z'],
  ['b', 'middle back', 'M112,100 C118,92 128,88 136,92 C141,100 142,112 139,124 C132,130 122,132 112,130 C109,120 109,110 112,100 Z'],
  ['b', 'triceps', 'M141,128 C147,124 156,125 159,132 C162,148 161,164 157,178 C152,182 147,182 144,178 C141,162 140,146 141,128 Z'],
  ['b', 'forearms', 'M144,184 C150,181 160,181 164,188 C168,204 169,226 166,246 L156,248 C152,228 147,206 144,184 Z'],
  ['b', 'lats', 'M112,132 C122,132 132,130 140,128 C141,144 140,160 137,176 C134,192 128,206 120,216 C116,206 114,190 113,174 C112,160 111,146 112,132 Z'],
  ['b', 'lower back', 'M100,164 C104,164 110,166 113,174 C115,192 116,212 114,234 L100,236 Z'],
  ['b', 'abductors', 'M114,234 C124,228 138,228 145,236 C148,242 148,250 146,256 C140,248 128,242 114,240 Z'],
  ['b', 'glutes', 'M100,242 C108,238 122,238 134,243 C145,249 149,262 147,276 C145,290 134,300 118,301 C110,302 104,302 100,302 Z'],
  ['b', 'hamstrings', 'M124,304 C132,300 142,300 146,306 C148,322 145,338 138,350 C133,346 129,336 127,324 C125,316 124,310 124,304 Z'],
  ['b', 'hamstrings', 'M103,305 C110,303 120,303 124,304 C124,316 127,332 130,348 C124,352 116,352 110,346 C108,332 106,318 107,304 Z'],
  ['b', 'calves', 'M122,364 C130,358 138,364 140,378 C141,392 137,404 129,410 C126,398 124,382 122,364 Z'],
  ['b', 'calves', 'M111,366 C115,360 121,362 122,370 C124,384 126,398 127,410 C120,408 113,400 111,390 C109,382 109,372 111,366 Z'],
  ['b', 'calves', 'M115,412 L133,412 C131,418 129,424 127,428 L120,428 C118,422 116,416 115,412 Z'],
]

function Figure(props: { view: 'f' | 'b'; level: (m: string) => number; hot: string | null; onPick: (m: string) => void }) {
  const shapes = SHAPES.filter((s) => s[0] === props.view)
  const draw = (list: Shape[]) =>
    list.map(([, m, d]) => (
      <path
        key={d}
        d={d}
        class={`mm l${props.level(m)}${props.hot === m ? ' hot' : ''}`}
        onPointerDown={() => props.onPick(m)}
      />
    ))
  return (
    <>
      <path class="mm-skin" d={SILHOUETTE} />
      <path class="mm-skin" d={SILHOUETTE} transform="translate(200,0) scale(-1,1)" />
      {draw(shapes)}
      <g transform="translate(200,0) scale(-1,1)">{draw(shapes.filter((s) => s[3] !== false))}</g>
    </>
  )
}

/**
 * Body map of the muscles worked: darker = more sets (in dark mode: brighter). Tap a muscle to see
 * its sets. `work` = sets per muscle (primary 1, secondary ½).
 */
export function MuscleMap(props: {
  work: Map<string, number>
  lang: Settings['lang']
  list?: boolean
  /** one exercise: `work` is its share per muscle (1 main, ½ secondary), shown as main / secondary */
  roles?: boolean
}) {
  const { work, lang } = props
  const [hot, setHot] = useState<string | null>(null)
  const max = Math.max(0, ...work.values())
  const level = (m: string) => muscleLevel(work.get(m) ?? 0, max)
  const rows = MUSCLE_ORDER.filter((m) => (work.get(m) ?? 0) > 0).sort((a, b) => work.get(b)! - work.get(a)!)
  const name = (m: string) => label(MUSCLE_LABEL, m, lang)
  const pick = (m: string) => setHot(hot === m ? null : m)
  const hotSets = hot ? (work.get(hot) ?? 0) : 0
  return (
    <div class="muscle-map">
      <svg
        viewBox="0 0 420 446"
        role="img"
        aria-label={rows.length ? `Muscles worked, most first: ${rows.map((m) => `${name(m)} ${fmtSets(work.get(m)!)} sets`).join(', ')}` : 'No muscles worked'}
      >
        <Figure view="f" level={level} hot={hot} onPick={pick} />
        <g transform="translate(220,0)">
          <Figure view="b" level={level} hot={hot} onPick={pick} />
        </g>
      </svg>
      <p class="mm-caption" aria-live="polite">
        {hot ? (
          <>
            <strong>{name(hot)}</strong> ·{' '}
            {!hotSets ? 'not worked' : props.roles ? (hotSets >= 1 ? 'main muscle' : 'secondary') : `${fmtSets(hotSets)} ${hotSets <= 1 ? 'set' : 'sets'}`}
          </>
        ) : props.roles ? (
          <span class="mm-legend" aria-hidden="true">
            <span class="mm-key l4" /> Main <span class="mm-key l2 gap" /> Secondary
          </span>
        ) : (
          <span class="mm-legend" aria-hidden="true">
            Less <span class="mm-key l1" /> <span class="mm-key l2" /> <span class="mm-key l3" /> <span class="mm-key l4" /> More
          </span>
        )}
      </p>
      {props.list !== false && rows.length > 0 && (
        <ul class="mm-list">
          {rows.map((m) => (
            <li key={m}>
              <button class={`mm-row${hot === m ? ' on' : ''}`} onClick={() => pick(m)}>
                <span class={`mm-dot l${level(m)}`} aria-hidden="true" />
                <span class="grow">{name(m)}</span>
                <span class="muted">{fmtSets(work.get(m)!)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
