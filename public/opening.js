/*
 * Opening the app: a dumbbell of stone cracks and breaks, and the logo that was inside turns once and stops. index.html runs
 * this before anything else, so that it plays while the app loads under it. It leaves when it's over and the app is there
 * (src/lib/splash.ts says so), or at a tap.
 *
 * It's for an app that was closed. A page that reloads, a workout in progress, the first visit (its pictures aren't on the phone
 * yet) and who wants less movement get only the logo, for as long as the app takes.
 *
 * What moves has one animation of its transform and another of its opacity, as long as the whole, so that the phone plays them
 * by itself however busy the app is. The two reels, drawn in 3D by tools/build_logo.py, go on a canvas: by the time the stone
 * breaks, the app has loaded.
 */
{
  const OUT = 'cubic-bezier(0.2, 0.8, 0.2, 1)'
  const LEAVE = 'cubic-bezier(0.5, 0, 0.9, 0.5)'
  const SOFT = 'ease-in-out'
  /** When the stone breaks, and when it's all over (ms). */
  const BREAK = 900
  const END = 2620
  /** The cracks: when, and how hard it jumps. */
  const CRACKS = [
    [330, 1],
    [560, 1.7],
    [750, 2.6],
  ]
  /** The reels, thirty pictures a second in strips of a few: how many, how many in a strip, their size, and which is the first one. */
  const SPIN = { name: 'spin', count: 37, strip: 7, w: 512, h: 512, first: 0 }
  const BITS = { name: 'bits', count: 19, strip: 5, w: 436, h: 898, first: 1 }

  const cover = document.getElementById('splash')
  const stored = (store, key) => {
    try {
      return window[store].getItem(key)
    } catch {
      return null
    }
  }
  const add = (parent, name, el = document.createElement('div')) => {
    el.className = `splash-${name}`
    parent.append(el)
    return el
  }
  const image = (name) => {
    const img = new Image()
    img.alt = ''
    img.src = `img/opening/${name}.webp`
    return img
  }
  const picture = async (name) => {
    const img = image(name)
    await img.decode()
    return img
  }

  const all = add(cover, 'all')
  const ground = add(all, 'ground')
  const stage = add(all, 'stage')

  const plays =
    !matchMedia('(prefers-reduced-motion: reduce)').matches &&
    navigator.serviceWorker?.controller &&
    !stored('sessionStorage', 'opened') &&
    !stored('localStorage', 'training')
  /** There's nothing left to see; the app is there; it was tapped; it's leaving. */
  let over = !plays
  let ready = false
  let tapped = false
  let left = false

  const leave = () => {
    if (!over || !ready || left) return
    left = true
    // the tap that skipped it ends here, not on what appears under the finger
    if (!tapped) cover.classList.add('out')
    const gone = () => {
      if (!cover.isConnected) return
      cover.remove()
      cover.dispatchEvent(new Event('gone'))
    }
    // whatever happens to the animations (the app in the background), it goes away
    setTimeout(gone, 1000)
    const to = (el, end, duration, easing = 'linear') => el.animate([{}, end], { duration, easing, fill: 'forwards' }).finished
    if (!plays) return to(cover, { opacity: 0 }, 220).then(gone)
    // the gem comes at you, and the violet opens
    to(stage, { transform: 'scale(2.6)', opacity: 0 }, 400, LEAVE)
    for (const el of all.querySelectorAll('.splash-light, .splash-bits')) to(el, { opacity: 0 }, 260)
    return to(ground, { opacity: 0 }, 400, SOFT).then(gone)
  }
  const finish = () => {
    over = true
    leave()
  }
  // answered, so that splash.ts knows that somebody takes care of it; with a workout in progress nothing is waited for
  cover.addEventListener('ready', (e) => {
    e.preventDefault()
    ready = true
    over ||= e.detail
    leave()
  })
  cover.addEventListener('pointerdown', () => {
    tapped = true
    finish()
  })

  const play = async () => {
    const [rock, crack1, crack2, crack3, logo, ...lights] = await Promise.all(['stone', 'crack1', 'crack2', 'crack3', 'logo', 'lit1', 'lit2', 'lit3'].map(picture))
    try {
      sessionStorage.setItem('opened', '1')
    } catch {
      /* without storage it plays every time */
    }

    const playing = []
    /** Everything one element does: when, what, and how it goes to the next. */
    const score = (el, rows) => {
      const last = rows.at(-1)
      const whole = [...(rows[0][0] ? [[0, rows[0][1]]] : []), ...rows, ...(last[0] < END ? [[END, last[1]]] : [])]
      playing.push(el.animate(whole.map(([at, what, easing = 'linear']) => ({ ...what, offset: at / END, easing })), { duration: END, fill: 'both' }))
    }
    /** Always the same chance: a number between -1 and 1. */
    const chance = (i, k) => (Math.sin(i * 12.9898 + k * 78.233) * 43758.5453) % 1

    // night closes in from the edges until it breaks, and then everything lights up
    const dusk = add(all, 'dusk')
    const light = add(all, 'light')
    all.append(stage)
    score(dusk, [
      [0, { opacity: 0 }, SOFT],
      [260, { opacity: 1 }],
      [BREAK, { opacity: 1 }, OUT],
      [BREAK + 240, { opacity: 0 }, SOFT],
      [END, { opacity: 0.45 }],
    ])
    score(light, [
      [300, { opacity: 0, transform: 'scale(0.5)' }],
      [360, { opacity: 0.4, transform: 'scale(0.62)' }],
      [540, { opacity: 0.3, transform: 'scale(0.6)' }],
      [590, { opacity: 0.62, transform: 'scale(0.76)' }],
      [730, { opacity: 0.55, transform: 'scale(0.76)' }],
      [BREAK, { opacity: 1, transform: 'scale(1)' }, OUT],
      [BREAK + 160, { opacity: 1, transform: 'scale(1.9)' }, SOFT],
      [BREAK + 900, { opacity: 0.55, transform: 'scale(1.35)' }],
    ])

    // the stone trembles more and more, and jumps at each crack
    const stone = add(stage, 'stone')
    stone.append(rock)
    score(stone, [
      [0, { opacity: 0 }],
      [170, { opacity: 1 }],
      [BREAK + 20, { opacity: 1 }],
      [BREAK + 34, { opacity: 0 }],
    ])
    const shakes = []
    for (let at = 262, i = 1; at < BREAK; at += 32, i++) {
      const jump = CRACKS.reduce((sum, [when, hard]) => sum + (at >= when ? hard * Math.exp((when - at) / 46) : 0), 0)
      const tremor = 0.12 + 1.1 * ((at - 230) / (BREAK - 230)) ** 2
      const far = tremor + jump * 0.7
      shakes.push([at, { transform: `translate(${chance(i, 1) * far}%, ${chance(i, 2) * far}%) rotate(${chance(i, 3) * far * 0.9}deg) scale(${1 + jump * 0.018 + tremor * 0.012})` }])
    }
    score(stone, [[0, { transform: 'scale(0.9)' }, OUT], [230, { transform: 'none' }], ...shakes, [BREAK, { transform: 'scale(1.05)' }], [BREAK + 34, { transform: 'scale(1.12)' }]])
    ;[crack1, crack2, crack3].forEach((crack, i) => {
      stone.append(crack)
      score(crack, [
        [CRACKS[i][0] - 14, { opacity: 0 }],
        [CRACKS[i][0] + 26, { opacity: 1 }],
      ])
    })

    // the gem that was inside; when it stops, its sharp picture, and a light goes over it from the left to the right
    const gem = add(stage, 'gem')
    const spin = add(gem, 'spin', document.createElement('canvas'))
    const stops = BREAK + ((SPIN.count - 4) * 1000) / 30
    score(gem, [
      [BREAK, { transform: 'scale(0.8)' }, OUT],
      [BREAK + 190, { transform: 'scale(1.1)' }, SOFT],
      [BREAK + 620, { transform: 'none' }],
    ])
    score(spin, [
      [BREAK + 20, { opacity: 0 }],
      [BREAK + 34, { opacity: 1 }],
      [stops + 110, { opacity: 1 }],
      [stops + 140, { opacity: 0 }],
    ])
    gem.append(logo)
    score(logo, [
      [stops, { opacity: 0 }],
      [stops + 110, { opacity: 1 }],
    ])
    lights.forEach((lit, i) => {
      const at = BREAK + 1090 + i * 125
      gem.append(lit)
      score(lit, [
        [at, { opacity: 0 }, SOFT],
        [at + 130, { opacity: 0.95 }, SOFT],
        [at + 380, { opacity: 0 }],
      ])
    })

    // its pieces, a flash, and everything shakes
    const bits = add(all, 'bits', document.createElement('canvas'))
    score(bits, [
      [BREAK + 20, { opacity: 0 }],
      [BREAK + 34, { opacity: 1 }],
      [BREAK + 560, { opacity: 1 }],
      [BREAK + 640, { opacity: 0 }],
    ])
    score(add(all, 'flash'), [
      [BREAK - 30, { opacity: 0, transform: 'scale(0.2)' }],
      [BREAK + 24, { opacity: 0.95, transform: 'scale(0.9)' }, OUT],
      [BREAK + 420, { opacity: 0, transform: 'scale(1.5)' }],
    ])
    const quake = []
    for (let t = 0, i = 1; t < 330; t += 30, i++) {
      const k = Math.exp(-t / 85) * 9
      quake.push([BREAK + t, { transform: `translate(${chance(i, 11) * k}px, ${(i % 2 ? 1 : -1) * k}px)` }])
    }
    score(all, [[0, { transform: 'none' }], ...quake, [BREAK + 340, { transform: 'none' }]])

    // the reels keep the time of everything else, which holds its breath if a strip isn't ready when it's due
    const clock = playing[0]
    const reels = [
      [SPIN, spin],
      [BITS, bits],
    ].map(([reel, canvas]) => {
      Object.assign(canvas, { width: reel.w, height: reel.h })
      const files = Array.from({ length: Math.ceil(reel.count / reel.strip) }, (_, i) => image(`${reel.name}-${i}`))
      return { ...reel, files, strips: [], ctx: canvas.getContext('2d'), shown: -1 }
    })
    let patience = 0
    const frame = () => {
      if (!cover.isConnected) return reels.forEach((r) => r.strips.forEach((s) => s.close?.()))
      const at = clock.currentTime ?? 0
      let late = false
      for (const r of reels) {
        const i = Math.min(r.count - 1, Math.max(0, Math.floor(((at - BREAK) * 30) / 1000) - r.first))
        const strip = r.strips[Math.floor(i / r.strip)]
        if (!strip) late ||= at > BREAK - 60
        else if (i !== r.shown) {
          r.shown = i
          r.ctx.clearRect(0, 0, r.w, r.h)
          r.ctx.drawImage(strip, (i % r.strip) * r.w, 0, r.w, r.h, 0, 0, r.w, r.h)
        }
      }
      if (late && clock.playState === 'running') {
        for (const a of playing) a.pause()
        patience = setTimeout(finish, 1500)
      } else if (!late && clock.playState === 'paused') {
        for (const a of playing) a.play()
        clearTimeout(patience)
      }
      requestAnimationFrame(frame)
    }
    requestAnimationFrame(frame)
    // made ready one by one, once the stone is on the screen: some phones stop while they do it, and what's already moving doesn't
    const load = async () => {
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
      for (let i = 0; i < 6; i++)
        for (const { files, strips } of reels) {
          if (!files[i]) continue
          await files[i].decode()
          strips[i] = await createImageBitmap(files[i]).catch(() => files[i])
        }
    }
    load().catch(finish)
    // whatever happens to them, it ends
    setTimeout(finish, END + 3000)
    await clock.finished
    finish()
    // the app is slow today: the light breathes while it comes
    if (!left) light.animate([{ opacity: 0.55 }, { opacity: 1 }, { opacity: 0.55 }], { duration: 1600, iterations: Infinity, easing: SOFT })
  }

  if (plays) play().catch(finish)
  else
    picture('logo').then(
      (logo) => {
        stage.append(logo)
        logo.animate([{ opacity: 0 }, { opacity: 1 }], 160)
      },
      () => {},
    )
}
