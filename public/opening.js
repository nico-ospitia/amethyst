/*
 * Opening the app: out of a point of light grows a crystal; it blooms at its ends and closes into the logo. index.html runs this
 * before anything else, so that it plays while the app loads under it. It leaves when it's over and the app is there
 * (src/lib/splash.ts says so), or at a tap. With leaving and all, it's under 2.3 seconds.
 *
 * It's for an app that was closed: the installed one plays it each time it starts. A page that reloads in a browser, whoever is
 * back from Google's page, a workout in progress, the first visit (its pictures aren't on the phone yet), who wants less movement
 * and an iPhone from before iOS 15 get only the logo, for as long as the app takes.
 *
 * The service worker brings its pictures. It doesn't begin until it has stored the whole app, which takes minutes of having it
 * open, but they're the first thing it stores (vite.config.ts): until it begins, they're taken from there.
 *
 * What moves has a single animation, as long as the whole, of its transform and its opacity: the phone plays them by itself,
 * however busy the app is. The growth, drawn in 3D, is played picture by picture: opening-reel.js gets them ready, and what takes
 * the app longest waits until it's over (`calm` in splash.ts).
 */
{
  const OUT = 'cubic-bezier(0.2, 0.8, 0.2, 1)'
  const BACK = 'cubic-bezier(0.34, 1.45, 0.64, 1)'
  const LEAVE = 'cubic-bezier(0.5, 0, 0.9, 0.5)'
  const SOFT = 'ease-in-out'
  /** When it starts to grow, when its crystals close into the heads, when it stops, and when it's all over (ms). */
  const GROW = 120
  const CLOSE = GROW + 800
  const STOP = GROW + 1130
  const END = 1730
  /** The size of its pictures, and how many a second. */
  const PIXELS = 896
  const RATE = 60

  const cover = document.getElementById('splash')
  const stored = (key) => {
    try {
      return localStorage.getItem(key)
    } catch {
      return null
    }
  }
  const add = (parent, name, el = document.createElement('div')) => {
    el.className = `splash-${name}`
    parent.append(el)
    return el
  }
  const served = navigator.serviceWorker?.controller
  const kept = async (name) => caches.match(`img/opening/${name}.webp`, { ignoreSearch: true })
  const picture = async (name) => {
    const img = new Image()
    img.alt = ''
    const file = served ? null : await kept(name).catch(() => null)
    img.src = file ? URL.createObjectURL(await file.blob()) : `img/opening/${name}.webp`
    await img.decode()
    return img
  }

  const all = add(cover, 'all')
  const ground = add(all, 'ground')
  const stage = add(all, 'stage')

  // An iPhone may open the installed app with what it had when it was closed: its sessionStorage, and the address it came back from
  // Google's page with. So what says that a page reloads is that it was here less than a second ago, and that it's back from Google,
  // the answer that it's waiting for (src/lib/google.ts).
  const installed = navigator.standalone || matchMedia('(display-mode: standalone)').matches
  const reloads = !installed && Date.now() - stored('closed') < 1000
  const state = new URLSearchParams(location.search).get('state')
  const fromGoogle = state && (!installed || stored('google')?.includes(state))
  addEventListener('pagehide', () => {
    try {
      localStorage.setItem('closed', Date.now())
    } catch {
      /* without storage it plays every time */
    }
  })
  let plays =
    !matchMedia('(prefers-reduced-motion: reduce)').matches && 'createImageBitmap' in window && !stored('training') && !reloads && !fromGoogle
  /** There's nothing left to see; the app is there; it was tapped; it's leaving. */
  let over = false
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
    for (const el of all.querySelectorAll('.splash-light, .splash-ring')) to(el, { opacity: 0 }, 260)
    return to(ground, { opacity: 0 }, 400, SOFT).then(gone)
  }
  /** The app draws in 3D what it has to, which takes some phones long, once nothing grows (`calm` in splash.ts). */
  const grown = () => {
    cover.classList.remove('growing')
    cover.dispatchEvent(new Event('grown'))
  }
  const finish = () => {
    over = true
    grown()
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
    setTimeout(grown, STOP)
    let clock = null
    /** Everything one element does: when, what, and how it goes to the next. */
    const score = (el, rows) => {
      const last = rows.at(-1)
      const whole = [...(rows[0][0] ? [[0, rows[0][1]]] : []), ...rows, ...(last[0] < END ? [[END, last[1]]] : [])]
      const a = el.animate(whole.map(([at, what, easing = 'linear']) => ({ ...what, offset: at / END, easing })), { duration: END, fill: 'both' })
      // what comes later goes with the rest
      if (clock?.startTime != null) a.startTime = clock.startTime
      clock ??= a
    }
    /** Always the same chance: a number between 0 and 1. */
    const chance = (i, k) => Math.abs((Math.sin(i * 12.9898 + k * 78.233) * 43758.5453) % 1)

    // night closes in from the edges until its crystals close, and then everything lights up
    const dusk = add(all, 'dusk')
    const light = add(all, 'light')
    const ring = add(all, 'ring')
    all.append(stage)
    score(dusk, [
      [0, { opacity: 0 }, SOFT],
      [220, { opacity: 1 }],
      [CLOSE, { opacity: 1 }, OUT],
      [CLOSE + 220, { opacity: 0 }, SOFT],
      [END, { opacity: 0.45 }],
    ])
    score(light, [
      [0, { opacity: 0, transform: 'scale(0.05)' }, OUT],
      [GROW, { opacity: 1, transform: 'scale(0.34)' }, SOFT],
      [GROW + 480, { opacity: 0.75, transform: 'scale(1.15)' }, SOFT],
      [CLOSE - 30, { opacity: 0.5, transform: 'scale(1.1)' }, OUT],
      [CLOSE + 120, { opacity: 1, transform: 'scale(1.8)' }, SOFT],
      [CLOSE + 640, { opacity: 0.55, transform: 'scale(1.35)' }],
    ])
    score(ring, [
      [CLOSE - 20, { opacity: 0, transform: 'scale(0.7)' }],
      [CLOSE + 20, { opacity: 0.9, transform: 'scale(0.8)' }, OUT],
      [CLOSE + 540, { opacity: 0, transform: 'scale(1.8)' }],
    ])

    // the point of light it's born from
    score(add(stage, 'seed'), [
      [0, { opacity: 0, transform: 'scale(0)' }, BACK],
      [GROW, { opacity: 1, transform: 'scale(1)' }],
      [GROW + 60, { opacity: 1, transform: 'scale(0.8)' }],
      [GROW + 220, { opacity: 0, transform: 'scale(1.6)' }],
    ])

    // it grows; when it stops, its sharp picture, and a light goes over it from the left to the right
    const gem = add(stage, 'gem')
    score(gem, [
      [CLOSE - 60, { transform: 'none' }, OUT],
      [CLOSE + 110, { transform: 'scale(1.05)' }, SOFT],
      [CLOSE + 420, { transform: 'none' }],
    ])
    const canvas = add(gem, 'grow', document.createElement('canvas'))
    canvas.width = canvas.height = PIXELS
    const ctx = canvas.getContext('2d')
    const pictures = new Map()
    const reel = new Worker('opening-reel.js', { name: served ? 'served' : 'kept' })
    reel.onmessage = ({ data: [i, picture] }) => pictures.set(i, picture)
    cover.addEventListener('gone', () => reel.terminate())
    let first = null
    const grow = (now) => {
      // counted from the first frame, so that a screen of sixty a second shows each of them once
      if (clock.startTime != null) first ??= { now, at: Math.floor(((clock.currentTime - GROW) * RATE) / 1000) + 0.5 }
      const at = first ? first.at + ((now - first.now) * RATE) / 1000 : -1
      const due = [...pictures.keys()].filter((i) => i <= at).sort((a, b) => a - b)
      if (due.length) {
        const picture = pictures.get(due.at(-1))
        ctx.clearRect(0, 0, PIXELS, PIXELS)
        ctx.drawImage(picture, (PIXELS - picture.width) / 2, (PIXELS - picture.height) / 2)
        for (const i of due) {
          pictures.get(i).close()
          pictures.delete(i)
        }
        reel.postMessage([due.length, Math.floor(at)])
      }
      if (cover.isConnected && !(clock.currentTime > STOP + 100)) requestAnimationFrame(grow)
    }
    requestAnimationFrame(grow)
    Promise.all(['logo', 'lit1', 'lit2', 'lit3'].map(picture)).then(
      ([logo, ...lights]) => {
        gem.append(logo, ...lights)
        score(logo, [
          [STOP - 10, { opacity: 0 }],
          [STOP + 80, { opacity: 1 }],
        ])
        score(canvas, [
          [STOP + 80, { opacity: 1 }],
          [STOP + 110, { opacity: 0 }],
        ])
        lights.forEach((lit, i) => {
          const at = STOP - 20 + i * 90
          score(lit, [
            [at, { opacity: 0 }, SOFT],
            [at + 110, { opacity: 0.95 }, SOFT],
            [at + 310, { opacity: 0 }],
          ])
        })
      },
      () => {},
    )

    // so much light when they close that it isn't seen how
    score(add(stage, 'flash'), [
      [CLOSE - 100, { opacity: 0, transform: 'scale(0.5)' }],
      [CLOSE - 20, { opacity: 0.8, transform: 'scale(0.9)' }, OUT],
      [CLOSE + 280, { opacity: 0, transform: 'scale(1.3)' }],
    ])

    // grains of light that go into it
    const unit = stage.offsetWidth / 100
    for (let i = 0; i < 26; i++) {
      const at = 20 + i * 18
      const lasts = 300 + 150 * chance(i, 6)
      const far = 62 + 26 * chance(i, 5)
      const place = (angle, r, size) => `translate(${Math.cos(angle) * r * unit}px, ${Math.sin(angle) * r * unit}px) scale(${size})`
      score(add(stage, 'grain'), [
        [at, { opacity: 0, transform: place(i * 2.4, far, 0.4) }, 'ease-in'],
        [at + lasts * 0.55, { opacity: 1, transform: place(i * 2.4 + 0.5, far * 0.45, 1) }, 'ease-in'],
        [at + lasts, { opacity: 0, transform: 'translate(0px, 0px) scale(0.3)' }],
      ])
    }

    await clock.finished
    finish()
    // the app is slow today: the light breathes while it comes
    if (!left) light.animate([{ opacity: 0.55 }, { opacity: 1 }, { opacity: 0.55 }], { duration: 1600, iterations: Infinity, easing: SOFT })
  }

  /** Only the logo, for as long as the app takes. */
  const still = () => {
    plays = false
    finish()
    picture('logo').then(
      (logo) => {
        stage.append(logo)
        logo.animate([{ opacity: 0 }, { opacity: 1 }], 160)
      },
      () => {},
    )
  }

  if (plays) {
    cover.classList.add('growing')
    // whatever happens, it ends
    setTimeout(finish, END + 400)
    // the logo is the last of its pictures to be stored
    const here = served ? play() : kept('logo').then((logo) => over || (logo ? play() : still()))
    here.catch(still)
  } else still()
}
