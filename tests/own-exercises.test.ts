import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it } from 'vitest'
import { allExercises, customExercises, getEx, library, reindex, twinOf } from '../src/lib/exercises'
import { moveOf } from '../src/lib/moves'
import { listed, sessions } from '../src/lib/state'
import type { Exercise } from '../src/lib/types'

const { ex: exercises } = JSON.parse(readFileSync(new URL('../public/data/exercises.json', import.meta.url), 'utf8')) as { ex: Exercise[] }

/** One of yours, as the form saves it: `st` is the closest from Strava's list. */
const yours = (en: string, st = 'Total Body', eq = ['bodyweight'], more: Partial<Exercise> = {}): Exercise => {
  const ex: Exercise = { id: `c:${en}`, en, es: en, g: 'Core', c: 'strength', eq, pm: ['obliques'], sm: [], t: 'wr', st, sx: 0, custom: true, ...more }
  reindex(ex)
  return ex
}
/** What the app shows for it. */
const shown = (ex: Exercise) => {
  customExercises.value = [ex]
  const { img, like } = getEx(ex.id)
  return { img, like, move: moveOf(getEx(ex.id)) }
}

describe('the exercises you create', () => {
  beforeEach(() => {
    exercises.forEach(reindex)
    library.value = exercises
    customExercises.value = []
    sessions.value = []
  })

  it('look like the one from the library with the same name, whatever they are based on', () => {
    const machine = 'a:Torso_Rotation_Machine'
    expect(shown(yours('Torso Rotation Machine', 'Russian Twist'))).toEqual({ img: undefined, like: machine, move: machine })
    expect(shown(yours('Torso rotation', 'Russian Twist', ['machine'])).move).toBe(machine)
    expect(shown(yours('Oblicuos', 'Russian Twist', ['machine'], { es: 'Máquina de rotación de torso' })).move).toBe(machine)
    // with a ball it's another exercise
    expect(shown(yours('Torso rotation', 'Russian Twist', ['swiss ball'])).like).toBe('f:Torso_Rotation')
    expect(shown(yours('Presses, bench', 'Bench Press', ['barbell'])).like).toBe('BENCH_PRESS_GENERIC')
  })

  it("don't take the picture of one that's done with something else", () => {
    // a machine is not a twist on the floor, nor are dumbbells a bar
    expect(shown(yours('Rotation 3000', 'Russian Twist', ['machine']))).toEqual({ img: undefined, like: undefined, move: undefined })
    expect(shown(yours('Oblique machine', 'Russian Twist')).like).toBeUndefined()
    expect(shown(yours('My bench press', 'Barbell Bench Press', ['dumbbell'])).like).toBeUndefined()
    expect(shown(yours('Something new')).like).toBeUndefined()
    // the photo saved by earlier versions doesn't stay
    expect(shown(yours('Rotation 3000', 'Russian Twist', ['machine'], { img: 'Russian_Twist' })).img).toBeUndefined()
  })

  it('look like the closest from Strava with the same equipment', () => {
    expect(shown(yours('Slow burpee', 'Burpee', ['bodyweight'], { t: 'reps' })).move).toBe('BURPEE')
    expect(shown(yours('Paused bench', 'Barbell Bench Press', ['barbell'])).img).toBe(exercises.find((e) => e.id === 'BARBELL_BENCH_PRESS')!.img)
    // a cable is a machine too
    expect(shown(yours('Pulldown, one arm', 'Lat Pulldown', ['machine'])).like).toBe('LAT_PULLDOWN')
  })

  it('stay as they were saved', () => {
    const ex = yours('Torso Rotation Machine', 'Russian Twist')
    shown(ex)
    expect(customExercises.value[0]).toBe(ex)
    expect(ex).not.toHaveProperty('like')
  })

  it('are listed instead of the one from the library with the same name, unless it has been done too', () => {
    const ex = yours('Torso Rotation Machine', 'Russian Twist')
    const named = () => listed.value.filter((x) => x.en === ex.en).map((x) => x.id)
    expect(named()).toEqual(['a:Torso_Rotation_Machine'])
    customExercises.value = [ex]
    expect(twinOf(ex)?.id).toBe('a:Torso_Rotation_Machine')
    expect(named()).toEqual([ex.id])
    expect(listed.value).toHaveLength(allExercises.value.length - 1)
    sessions.value = [{ id: 's', name: '', start: 1, end: 2, entries: [{ id: 'e', ex: 'a:Torso_Rotation_Machine', sets: [] }] }]
    expect(named()).toEqual([ex.id, 'a:Torso_Rotation_Machine'])
  })
})
