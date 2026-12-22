import type { ComponentChildren } from 'preact'

/*
 * The 31 things the volume is compared with (lib/equivalents.ts), drawn in one style: flat shapes lit from the upper
 * left, no outlines, shadows and small details that lean to violet. Each one stands on y = 0, centred on x = 0.
 */

export interface ThingArt {
  /** what it takes up, to pile it up */
  w: number
  h: number
  art: ComponentChildren
}

const INK = '#2c1d63'
/** light, middle and shadow of each material */
const WHITE = ['#ffffff', '#ece7fa', '#bfb4e2'] as const
const GOLD = ['#ffe08c', '#f4b63a', '#c9821b'] as const
const STEEL = ['#e9e6f8', '#b9b4d6', '#827ba9'] as const
const DARK = ['#8a7fb4', '#5a4f86', '#3c3264'] as const
const RED = ['#ff9db0', '#ec4f6f', '#b92c56'] as const
const BRONZE = ['#e8b184', '#c07f4d', '#8b5231'] as const
const PINK = ['#ffc9d9', '#f59bb8', '#d06a93'] as const
const VIOLET = ['#b9a2ff', '#7c56f7', '#5230c8'] as const
const BLUE = ['#9cc4ff', '#4f8cf0', '#2f5fc4'] as const

/** A box in perspective from above, for the brick and the pool: along, across, up → x, y. */
const iso = (u: number, v: number, z = 0, c = 9, s = 4.4): string => `${((u - v) * c).toFixed(1)},${((u + v) * s - z).toFixed(1)}`

const HEART = 'M0 0C-9 -8 -24 -17 -24 -30C-24 -39 -17 -44 -11 -44C-6 -44 -2 -41 0 -37C2 -41 6 -44 11 -44C17 -44 24 -39 24 -30C24 -17 9 -8 0 0Z'
const HEART_SHADE = 'M0 0C9 -8 24 -17 24 -30C24 -37 20 -42 15 -43.6C20 -30 12 -14 -4 -3.4Z'

const HAIR = 'M-17 -3C-27 -13 -20 -29 -8 -26C2 -23 -3 -11 -10 -15C-19 -21 -7 -39 5 -34C14 -30 9 -17 2 -20C-6 -25 6 -43 16 -34C24 -26 17 -13 20 -1'

export const ART: Record<string, ThingArt> = {
  // ---------------------------------------------------------------- tiny
  pubic: {
    w: 46,
    h: 40,
    art: (
      <g fill="none" stroke-linecap="round" stroke-linejoin="round">
        <path d={HAIR} stroke="#7d4c33" stroke-width="3.8" />
        <path d={HAIR} stroke="#c08a63" stroke-width="1.1" transform="translate(-.8 -.7)" />
      </g>
    ),
  },
  mosquito: {
    w: 62,
    h: 48,
    art: (
      <g transform="translate(-1.3 -0.8)">
        <g fill="none" stroke={DARK[1]} stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
          <path d="M-12 -20L-21 -13L-24 0M-9 -19L-10 -8L-15 0M-5 -19L2 -9L-1 0M-3 -20L12 -13L13 0M0 -22L18 -30L25 -15" />
          <path d="M-22 -19L-28 -3" stroke-width="2" />
        </g>
        <ellipse cx="9" cy="-38" rx="18" ry="5.4" transform="rotate(-24 9 -38)" fill={WHITE[2]} />
        <ellipse cx="13" cy="-31" rx="19" ry="5" transform="rotate(-10 13 -31)" fill={WHITE[1]} />
        <ellipse cx="9" cy="-17" rx="16" ry="5.6" transform="rotate(16 9 -17)" fill={RED[1]} />
        <path d="M-3 -16C6 -10 16 -8 24 -11C20 -5 4 -8 -3 -16Z" fill={RED[2]} />
        <path d="M3 -24.6L1 -14M9.5 -23L7.5 -11.4M16 -20.5L14 -9.5" stroke={RED[0]} stroke-width="1.4" />
        <ellipse cx="-9" cy="-23" rx="8.5" ry="7.5" fill={DARK[1]} />
        <path d="M-14 -28C-10 -31 -4 -30 -2 -26C-6 -28 -10 -28 -14 -28Z" fill={DARK[0]} />
        <circle cx="-19" cy="-21" r="5.2" fill={DARK[2]} />
        <circle cx="-20.5" cy="-22.4" r="2" fill={RED[0]} />
      </g>
    ),
  },
  feather: {
    w: 29,
    h: 60,
    art: (
      <>
        <path d="M-7 -13C-18 -26 -12 -48 9 -58C6 -40 4 -26 -7 -13Z" fill={WHITE[1]} />
        <path d="M-7 -13C-1 -22 6 -40 9 -58C19 -42 15 -22 -7 -13Z" fill={WHITE[2]} />
        <path d="M-13.5 -31L-5 -27M-12 -40L-1 -34M-6 -48L3 -42M13 -36L4 -33M10 -25L0 -24" stroke="#9a8ec8" stroke-width="1.1" stroke-linecap="round" />
        <path d="M-12 0C-8 -14 4 -32 9 -58" fill="none" stroke="#8d80bd" stroke-width="1.8" stroke-linecap="round" />
        <path d="M-7 -13C-13 -12 -14 -8 -12 -7M-7 -12C-3 -11 -2 -7 -5 -6" fill="none" stroke={WHITE[2]} stroke-width="1.8" stroke-linecap="round" />
      </>
    ),
  },
  bee: {
    w: 53,
    h: 40,
    art: (
      <>
        <ellipse cx="7" cy="-31" rx="11" ry="7" transform="rotate(24 7 -31)" fill={WHITE[2]} />
        <ellipse cx="-3" cy="-32" rx="10" ry="7" transform="rotate(-18 -3 -32)" fill={WHITE[1]} />
        <path d="M19 -14L26 -12L19 -9Z" fill={INK} />
        <path d="M-15 -14C-15 -23 -7 -27 3 -27C14 -27 21 -21 21 -13.5C21 -6 14 -1 3 -1C-7 -1 -15 -5 -15 -14Z" fill={GOLD[1]} />
        <path d="M-13 -20C-9 -26 -3 -27 3 -27C8 -27 12 -26 15 -24C6 -25 -6 -25 -13 -20Z" fill={GOLD[0]} />
        <path d="M-4.5 -26C-1 -19 -1 -8 -4 -1.6C-1 -1 1.5 -1 3.5 -1C6 -9 6 -19 2.5 -27C0 -27 -2 -26.7 -4.5 -26ZM10 -26.2C13.5 -19 13.5 -8 10.5 -1.8C13 -2.3 15.5 -3.5 17 -5C19 -12 18.5 -18 16.5 -22.8C14.8 -24.5 12.5 -25.6 10 -26.2Z" fill={INK} />
        <path d="M-15 -12C-14 -5 -6 -1 3 -1C14 -1 21 -6 21 -13C17 -5 4 -3 -15 -12Z" fill={INK} opacity=".22" />
        <circle cx="-17" cy="-15" r="7.5" fill={DARK[2]} />
        <circle cx="-19.5" cy="-16.5" r="2.2" fill="#fff" />
        <path d="M-19 -22C-20 -27 -23 -29 -26 -28M-15 -22C-15 -27 -17 -31 -20 -32" fill="none" stroke={DARK[2]} stroke-width="1.7" stroke-linecap="round" />
      </>
    ),
  },
  carat: {
    w: 48,
    h: 38,
    art: (
      <>
        <path d="M-15 -38H15L24 -25L0 0L-24 -25Z" fill="#cfe0ff" />
        <path d="M-15 -38L-24 -25H-10ZM15 -38L10 -25H24Z" fill="#eef4ff" />
        <path d="M-15 -38L-10 -25L0 -38Z" fill="#ffffff" />
        <path d="M0 -38L-10 -25H10Z" fill="#b9ccff" />
        <path d="M0 -38L10 -25L15 -38Z" fill="#dce7ff" />
        <path d="M-24 -25L0 0L-10 -25Z" fill="#b4c4ff" />
        <path d="M-10 -25L0 0L10 -25Z" fill="#e4ecff" />
        <path d="M10 -25L0 0L24 -25Z" fill="#8f9df0" />
      </>
    ),
  },
  tictac: {
    w: 42,
    h: 24,
    art: (
      <>
        <rect x="-21" y="-24" width="42" height="24" rx="12" fill="#dcf7ea" />
        <path d="M-20.6 -9C-19 -3.5 -14.5 0 -9 0H9C15.6 0 21 -5.4 21 -12C21 -14 20.5 -16 19.6 -17.7C19 -11 14 -7 8 -7H-9C-14 -7 -18 -7.5 -20.6 -9Z" fill="#9adcc0" />
        <rect x="-14" y="-20" width="20" height="4.6" rx="2.3" fill="#fff" />
        <circle cx="10.5" cy="-17.7" r="2.3" fill="#fff" />
      </>
    ),
  },
  lego: {
    w: 54,
    h: 39,
    art: (
      <g transform="translate(-9 -26.4)">
        <polygon points={`${iso(0, 2, 11)} ${iso(4, 2, 11)} ${iso(4, 2)} ${iso(0, 2)}`} fill={RED[1]} />
        <polygon points={`${iso(4, 2, 11)} ${iso(4, 0, 11)} ${iso(4, 0)} ${iso(4, 2)}`} fill={RED[2]} />
        <polygon points={`${iso(0, 0, 11)} ${iso(4, 0, 11)} ${iso(4, 2, 11)} ${iso(0, 2, 11)}`} fill="#f87389" />
        {[0, 1, 2, 3].flatMap((u) =>
          [0, 1].map((v) => {
            const [x, y] = iso(u + 0.5, v + 0.5, 11).split(',').map(Number)
            return (
              <g key={`${u}${v}`}>
                <path d={`M${x - 5} ${y - 3.6}V${y}a5 2.5 0 0 0 10 0V${y - 3.6}Z`} fill={RED[2]} />
                <path d={`M${x - 5} ${y - 3.6}V${y}a5 2.5 0 0 0 5 2.5V${y - 3.6}Z`} fill={RED[1]} />
                <ellipse cx={x} cy={y - 3.6} rx="5" ry="2.5" fill={RED[0]} />
              </g>
            )
          }),
        )}
      </g>
    ),
  },
  penny: {
    w: 46,
    h: 46,
    art: (
      <>
        <circle cy="-23" r="23" fill={BRONZE[2]} />
        <circle cx="-.6" cy="-23.6" r="21.8" fill={BRONZE[0]} />
        <circle cy="-23" r="19.5" fill="#d08a56" />
        <path d="M-10 -5.6C-11 -12 -7 -14 -7.5 -19C-13 -25 -11 -39 1 -39C8 -39 10 -34 9.5 -29.5L12.5 -24L10 -23L10.5 -20.5L8.8 -19.5C10 -14.5 6 -12.5 3 -13.5C3.5 -10 6 -8 9 -5.7C3 -3.2 -5 -3.2 -10 -5.6Z" fill={BRONZE[2]} />
        <path d="M-7.5 -19C-13 -25 -11 -39 1 -39C4 -39 6.2 -38 7.6 -36.4C2 -37 -1 -33 -1.5 -29C-2 -25 -4 -21 -7.5 -19Z" fill="#74421f" />
        <path d="M-17 -30A19 19 0 0 1 -9 -39.5" fill="none" stroke="#ffd9b8" stroke-width="2" stroke-linecap="round" />
      </>
    ),
  },
  pingpong: {
    w: 42,
    h: 42,
    art: (
      <>
        <circle cy="-21" r="21" fill={WHITE[1]} />
        <path d="M14.8 -35.9A21 21 0 1 1 -18.5 -11C-6 -4 16 -12 14.8 -35.9Z" fill={WHITE[2]} />
        <path d="M-19 -30C-6 -29 6 -20 9 -2" fill="none" stroke="#a89ad4" stroke-width="1.3" />
        <ellipse cx="-8" cy="-32" rx="5" ry="3.4" transform="rotate(-34 -8 -32)" fill="#fff" />
        <path d="M5 -27.5l1.3 2.7 3 .4-2.2 2 .6 2.9-2.7-1.5-2.6 1.5.5-2.9-2.2-2 3-.4z" fill={VIOLET[1]} />
      </>
    ),
  },
  airpod: {
    w: 33,
    h: 54,
    art: (
      <g transform="translate(1.6 0)">
        <ellipse cx="-11" cy="-34" rx="6" ry="8.5" transform="rotate(-28 -11 -34)" fill={STEEL[2]} />
        <ellipse cx="-13" cy="-33" rx="3" ry="5" transform="rotate(-28 -13 -33)" fill={INK} />
        <path d="M-9 -44C-6 -52 4 -56 10 -51C16 -46 15 -36 13 -28L11.5 -3.5C11.3 -1.3 9.5 0 7.5 0C5 0 3 -1.5 3 -4V-25C-5 -26 -11 -35 -9 -44Z" fill={WHITE[1]} />
        <path d="M13.9 -44C15.2 -39 14.2 -33 13 -28L11.5 -3.5C11.3 -1.3 9.5 0 7.5 0L8 -26C11 -31 13.5 -37 13.9 -44Z" fill={WHITE[2]} />
        <path d="M3 -4C3 -1.5 5 0 7.5 0C9.5 0 11.3 -1.3 11.5 -3.5L11.7 -6H3Z" fill={STEEL[2]} />
        <rect x="-3" y="-50" width="10" height="4" rx="2" transform="rotate(-20 2 -48)" fill={INK} />
        <path d="M-6 -42C-5 -46 -3 -48 -1 -49" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" />
      </g>
    ),
  },
  // ---------------------------------------------------------------- hand-sized to car-sized
  banana: {
    w: 57,
    h: 34,
    art: (
      <>
        <path d="M-26 -31C-25 -12 -13 0 4 0C15 0 24 -6 28 -15L24 -20C16 -13 6 -12 -3 -16C-11 -19 -17 -25 -20 -33Z" fill={GOLD[1]} />
        <path d="M-26 -31C-25 -12 -13 0 4 0C15 0 24 -6 28 -15L26.5 -17C20 -9 11 -5.5 1 -6.5C-11 -8 -20 -18 -23 -32Z" fill={GOLD[2]} />
        <path d="M-17 -26C-13 -18 -7 -13 0 -11.5" fill="none" stroke={GOLD[0]} stroke-width="2.4" stroke-linecap="round" />
        <path d="M-27 -30.5L-26 -34H-20.5L-20 -32.5Z" fill="#6d4a2a" />
        <path d="M28 -15L29.3 -18.5L26 -21.5L24 -20Z" fill="#6d4a2a" />
      </>
    ),
  },
  einstein: {
    w: 54,
    h: 44,
    art: (
      <>
        <path d="M8 -12C7 -6 9 -3 8 0H15C16 -4 17 -8 17 -13Z" fill={PINK[2]} />
        <path d="M5 -16C6 -8 14 -6 20 -8C27 -10 28 -17 25 -20Z" fill="#c55c86" />
        <path d="M8 -15L23 -12M10 -11.5L20 -9" stroke={PINK[1]} stroke-width="1.3" stroke-linecap="round" />
        <path d="M-25 -20C-29 -27 -25 -35 -18 -36C-16 -42 -7 -45 -1 -42C6 -46 16 -43 18 -37C25 -35 29 -27 25 -20C21 -14 12 -16 7 -15C2 -12 -5 -11 -9 -13C-16 -10 -23 -13 -25 -20Z" fill={PINK[1]} />
        <path d="M-25 -20C-23 -13 -16 -10 -9 -13C-5 -11 2 -12 7 -15C12 -16 21 -14 25 -20C27 -23 27.5 -26.5 26.5 -29.5C22 -21 10 -21 2 -19C-8 -16 -18 -16 -25 -20Z" fill={PINK[2]} />
        <path d="M-18 -36C-15 -35 -13 -32 -14 -29M-20 -25C-15 -27 -11 -25 -10 -21M-1 -42C-5 -39 -6 -35 -3 -32C0 -30 0 -26 -3 -24M9 -37C5 -36 4 -32 7 -29M18 -37C16 -33 17 -30 20 -29M12 -23C14 -26 18 -26 20 -24M-9 -36C-8 -34 -8 -32 -9 -31" fill="none" stroke="#b94f7c" stroke-width="1.8" stroke-linecap="round" />
        <path d="M-22 -31C-21 -33 -19 -34 -17 -34M-10 -41C-8 -42 -6 -42 -4 -41.5M8 -42C10 -42.5 12 -42 13.5 -41" fill="none" stroke={PINK[0]} stroke-width="2" stroke-linecap="round" />
      </>
    ),
  },
  ostrich: {
    w: 40,
    h: 50,
    art: (
      <>
        <path d="M0 0C-12 0 -20 -9 -20 -21C-20 -35 -10 -50 0 -50C10 -50 20 -35 20 -21C20 -9 12 0 0 0Z" fill="#fbeed3" />
        <path d="M0 0C12 0 20 -9 20 -21C20 -30 16 -39 10.5 -44.8C14 -26 4 -10 -17 -10.5C-13.5 -4 -7.5 0 0 0Z" fill="#dcc096" />
        <ellipse cx="-8" cy="-34" rx="3.6" ry="6.4" transform="rotate(20 -8 -34)" fill="#fff" />
        <g fill="#c9a878">
          <circle cx="2" cy="-37" r="1" />
          <circle cx="6" cy="-28" r="1.2" />
          <circle cx="-3" cy="-24" r="1" />
          <circle cx="-11" cy="-18" r="1.2" />
          <circle cx="1" cy="-15" r="1" />
          <circle cx="12" cy="-18" r="1.2" fill="#b38f5f" />
          <circle cx="6" cy="-7" r="1" fill="#b38f5f" />
        </g>
      </>
    ),
  },
  oscar: {
    w: 22,
    h: 61,
    art: (
      <>
        <path d="M-11 -9.5H11V-1.5C11 0 -11 0 -11 -1.5Z" fill={DARK[2]} />
        <path d="M3 -9.5H11V-1.5C11 -.7 7 -.2 3 -.1Z" fill="#2a2150" />
        <path d="M-9 -13H9L11 -9.5H-11Z" fill={DARK[1]} />
        <path d="M-6 -16H6V-13H-6Z" fill={GOLD[2]} />
        <path d="M-3.5 -16L-5 -32C-8 -36 -9 -41 -8 -45C-7 -48 -3 -48.5 -2.5 -50H2.5C3 -48.5 7 -48 8 -45C9 -41 8 -36 5 -32L3.5 -16Z" fill={GOLD[1]} />
        <path d="M1 -16L1.5 -33C4 -37 5 -43 2.5 -50C3 -48.5 7 -48 8 -45C9 -41 8 -36 5 -32L3.5 -16Z" fill={GOLD[2]} />
        <ellipse cy="-55.5" rx="4" ry="5.2" fill={GOLD[1]} />
        <path d="M.8 -50.3C3 -50.8 4 -53 4 -55.5C4 -58 3 -60 1 -60.6C2.5 -57 2.5 -53 .8 -50.3Z" fill={GOLD[2]} />
        <path d="M-6.5 -42L4 -38.5M6.5 -42L-4 -38.5" stroke={GOLD[0]} stroke-width="1.8" stroke-linecap="round" />
        <path d="M0 -38V-17" stroke={GOLD[0]} stroke-width="1.8" />
        <path d="M-2.6 -57C-2.4 -58.5 -1.5 -59.2 -.6 -59.4" fill="none" stroke={GOLD[0]} stroke-width="1.4" stroke-linecap="round" />
      </>
    ),
  },
  worldcup: {
    w: 30,
    h: 61,
    art: (
      <>
        <path d="M-10 -5L-11 0H11L10 -5Z" fill="#2c8a62" />
        <path d="M-8.5 -11H8.5L9 -8H-9Z" fill="#2c8a62" />
        <path d="M-9 -8H9L10 -5H-10Z" fill={GOLD[0]} />
        <path d="M-7 -14H7L8.5 -11H-8.5Z" fill={GOLD[1]} />
        <path d="M-6.5 -14C-5 -22 -8 -28 -13 -35C-17 -41 -14 -49 -9 -53H9C14 -49 17 -41 13 -35C8 -28 5 -22 6.5 -14Z" fill={GOLD[1]} />
        <path d="M6.5 -14C5 -22 8 -28 13 -35C17 -41 14 -49 9 -53L6 -45C9 -36 1 -27 1.5 -14Z" fill={GOLD[2]} />
        <path d="M-3.5 -14C-2 -24 -7 -30 -11 -37M-.5 -14C1 -22 5 -28 9.5 -35" fill="none" stroke={GOLD[0]} stroke-width="1.6" stroke-linecap="round" />
        <circle cy="-46" r="14" fill={GOLD[1]} />
        <path d="M9.5 -56.3A14 14 0 1 1 -12 -39C-3 -34 12 -41 9.5 -56.3Z" fill={GOLD[2]} />
        <path d="M-10 -54C-5 -51 -6 -47 -10 -45M0 -60C-1 -55 4 -54 5 -50C5 -47 0 -48 0 -44C1 -40 5 -41 6 -38" fill="none" stroke={GOLD[0]} stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" />
      </>
    ),
  },
  giraffe: {
    w: 48,
    h: 52,
    art: (
      <>
        <path d="M-12 -40V-48M12 -40V-48" stroke="#d99a3c" stroke-width="3" />
        <circle cx="-12" cy="-49" r="2.8" fill="#7a4326" />
        <circle cx="12" cy="-49" r="2.8" fill="#7a4326" />
        <path d={HEART} fill="#f7c566" />
        <g fill="#a95f30">
          <path d="M-22 -37L-15 -39L-12 -33L-16 -28L-23.5 -29Z" />
          <path d="M-9 -43.7L-4 -42L-1.5 -38L-6 -34L-10 -38Z" />
          <path d="M4 -41L9 -43.5L14 -41L12 -35L5 -35Z" />
          <path d="M17 -40L22.5 -36L23.9 -29L17 -29L15.5 -35Z" />
          <path d="M-9 -30L-2 -32L1 -26L-4 -21L-10 -24Z" />
          <path d="M4 -31L12 -31L14 -24L8 -20L3 -24Z" />
          <path d="M-20 -25L-13 -24L-11 -18L-15.5 -14.5Z" />
          <path d="M-8 -18L-2 -18L0 -11L-5 -8L-10 -11Z" />
          <path d="M3 -16L10 -17L12.5 -12L6 -6L2 -9Z" />
          <path d="M17 -25L23 -25L19.5 -17.5L15 -18Z" />
        </g>
        <path d={HEART_SHADE} fill={INK} opacity=".2" />
        <path d="M-19 -34C-18 -38 -15.5 -40 -12.5 -40.5" fill="none" stroke="#fff" stroke-opacity=".7" stroke-width="2.6" stroke-linecap="round" />
      </>
    ),
  },
  stanley: {
    w: 36,
    h: 62,
    art: (
      <>
        <path d="M-15 -30H15V-3C15 0 -15 0 -15 -3Z" fill={STEEL[1]} />
        <path d="M5 -30H15V-3C15 -1.5 10 -.9 5 -.8Z" fill={STEEL[2]} />
        <path d="M-15 -30H-9V-1.2C-13 -1.6 -15 -2.2 -15 -3Z" fill={STEEL[0]} />
        <path d="M-15 -24H15M-15 -18H15M-15 -12H15M-15 -6H15" stroke="#6b6394" stroke-width="1.1" />
        <path d="M-15 -30C-12 -36 -9 -36 -8 -39H8C9 -36 12 -36 15 -30Z" fill={STEEL[1]} />
        <path d="M4 -39H8C9 -36 12 -36 15 -30H6C6 -34 4 -36 4 -39Z" fill={STEEL[2]} />
        <path d="M-9.5 -33.5H9.5M-8 -39H8" stroke="#6b6394" stroke-width="1.1" />
        <path d="M-5 -39H5L4 -44H-4Z" fill={STEEL[2]} />
        <path d="M-17 -61H17C17 -51 10 -44 4 -44H-4C-10 -44 -17 -51 -17 -61Z" fill={STEEL[1]} />
        <path d="M8 -61H17C17 -51 10 -44 4 -44C8 -49 9 -55 8 -61Z" fill={STEEL[2]} />
        <path d="M-12.5 -58C-12 -53 -10 -50 -7.5 -48" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" />
        <rect x="-18" y="-62.5" width="36" height="3" rx="1.5" fill={STEEL[0]} />
      </>
    ),
  },
  coffee: {
    w: 44,
    h: 48,
    art: (
      <>
        <path d="M-16 -43C-22 -30 -24 -10 -19 -2C-12 1 12 1 19 -2C24 -10 22 -30 16 -43Z" fill="#d1a36b" />
        <path d="M16 -43C22 -30 24 -10 19 -2C14 0 5 .6 -3 .3C10 -6 13 -24 8 -43Z" fill="#a67844" />
        <path d="M-17 -41L-21 -48L-12 -45H12L21 -48L17 -41C9 -39 -9 -39 -17 -41Z" fill="#b98a52" />
        <path d="M-15 -42.5H15" stroke="#7b5530" stroke-width="1.3" stroke-dasharray="2.6 2" />
        <path d="M-17 -30C-19 -20 -19 -12 -17 -6" fill="none" stroke="#ecc894" stroke-width="2.2" stroke-linecap="round" />
        <ellipse cy="-19" rx="8" ry="11" transform="rotate(28 0 -19)" fill="#5d3620" />
        <path d="M5 -28.5C-2 -24 3 -15 -5 -9.5" fill="none" stroke="#d1a36b" stroke-width="2" stroke-linecap="round" />
      </>
    ),
  },
  sputnik: {
    w: 60,
    h: 40,
    art: (
      <>
        <g stroke-linecap="round">
          <path d="M-14 -32L29 -29M-12 -24L28 -14" stroke={STEEL[1]} stroke-width="2" />
          <path d="M-14 -20L20 -3M-18 -18L6 -.9" stroke={STEEL[2]} stroke-width="2" />
        </g>
        <circle cx="-16" cy="-26" r="14" fill={STEEL[1]} />
        <path d="M-6.5 -36.3A14 14 0 1 1 -28.5 -19.8C-19 -15 -5 -22 -6.5 -36.3Z" fill={STEEL[2]} />
        <path d="M-27 -34.5C-18 -34 -8 -26 -6 -16.5" fill="none" stroke="#655c90" stroke-width="1.4" />
        <ellipse cx="-20.5" cy="-33.5" rx="4.2" ry="2.7" transform="rotate(-32 -20.5 -33.5)" fill="#fff" />
        <circle cx="-8" cy="-31" r="1.7" fill="#655c90" />
        <circle cx="-12" cy="-19" r="1.7" fill="#4b4275" />
      </>
    ),
  },
  whaleheart: {
    w: 48,
    h: 58,
    art: (
      <>
        <path d="M0 -36C-2 -42 -3 -46 -2 -50C-7 -49 -13 -51 -15 -57C-9 -58 -3 -57 0 -53C3 -57 9 -58 15 -57C13 -51 7 -49 2 -50C3 -46 2 -42 0 -36Z" fill={BLUE[2]} />
        <path d="M-15 -57C-9 -58 -3 -57 0 -53V-50.5C-5 -49 -13 -51 -15 -57Z" fill={BLUE[1]} />
        <path d={HEART} fill={BLUE[1]} />
        <path d="M-23.5 -26C-21 -15.5 -8 -7 0 0C5 -4.5 13 -9.5 18 -15.5C8 -12 -12 -15 -23.5 -26Z" fill="#cfe2ff" />
        <path d="M-18.5 -21.5C-13 -13.5 -6 -8 1 -2M-11 -18C-7 -12.5 -1 -8.5 4.5 -4M-2 -15.2C1 -12 5 -9 9.5 -7.5M8 -14.5C10 -12.8 11.5 -12 13.5 -11" fill="none" stroke="#7fa6ec" stroke-width="1.3" stroke-linecap="round" />
        <path d={HEART_SHADE} fill={INK} opacity=".2" />
        <circle cx="-14" cy="-27" r="1.9" fill={INK} />
        <path d="M-19 -34C-18 -38 -15.5 -40 -12.5 -40.5" fill="none" stroke={BLUE[0]} stroke-width="2.8" stroke-linecap="round" />
      </>
    ),
  },
  harambe: {
    w: 55,
    h: 57,
    art: (
      <>
        <path d="M-17 -7C-19 -2 -14 0 -9 0H9C14 0 19 -2 17 -7L10 -15H-10Z" fill={DARK[2]} />
        <path d="M-14 -40C-25 -38 -29 -24 -27 -8C-26.5 -2 -24 0 -20 0C-16 0 -14.5 -3 -15 -8L-13 -22L13 -22L15 -8C14.5 -3 16 0 20 0C24 0 26.5 -2 27 -8C29 -24 25 -38 14 -40Z" fill={DARK[1]} />
        <path d="M14 -40C25 -38 29 -24 27 -8C26.5 -2 24 0 20 0C16 0 14.5 -3 15 -8C18 -20 17 -30 9 -36Z" fill={DARK[2]} />
        <path d="M-14 -32C-9 -36 9 -36 14 -32C16 -22 11 -13 0 -13C-11 -13 -16 -22 -14 -32Z" fill="#6f6398" />
        <path d="M0 -34V-24" stroke={DARK[2]} stroke-width="1.5" stroke-linecap="round" />
        <path d="M-12 -41C-13 -50 -7 -57 0 -57C7 -57 13 -50 12 -41C11 -34 6 -30.5 0 -30.5C-6 -30.5 -11 -34 -12 -41Z" fill={DARK[1]} />
        <path d="M4 -56.3C9.5 -54.5 13 -48 12 -41C11 -34 6 -30.5 0 -30.5C8 -36 9 -48 4 -56.3Z" fill={DARK[2]} />
        <path d="M-9 -45C-7 -48 -3 -47.5 0 -46C3 -47.5 7 -48 9 -45C10 -42 8 -41 8 -39C8 -34 4 -32 0 -32C-4 -32 -8 -34 -8 -39C-8 -41 -10 -42 -9 -45Z" fill="#a196c8" />
        <circle cx="-4" cy="-44" r="1.5" fill={INK} />
        <circle cx="4" cy="-44" r="1.5" fill={INK} />
        <path d="M-2.6 -39.5H-1.2M1.2 -39.5H2.6M-3.5 -35.5C-1.5 -34.3 1.5 -34.3 3.5 -35.5" stroke={INK} stroke-width="1.4" stroke-linecap="round" fill="none" />
        <path d="M-23 -28C-21.5 -32.5 -19 -35 -16 -36" fill="none" stroke={DARK[0]} stroke-width="2.2" stroke-linecap="round" />
      </>
    ),
  },
  konishiki: {
    w: 57,
    h: 58,
    art: (
      <>
        <path d="M-20 -17C-29 -13 -29 -3 -25 0H-8L-2 -9H2L8 0H25C29 -3 29 -13 20 -17Z" fill="#e2a17c" />
        <path d="M20 -17C29 -13 29 -3 25 0H12C18 -4 20 -10 14 -17Z" fill="#c07d5c" />
        <path d="M-12 -43C-24 -41 -30 -31 -28 -19C-26 -12 -20 -9 -13 -9H13C20 -9 26 -12 28 -19C30 -31 24 -41 12 -43Z" fill="#f3bd9a" />
        <path d="M12 -43C24 -41 30 -31 28 -19C26 -12 20 -9 13 -9H5C20 -12 25 -30 12 -43Z" fill="#d99672" />
        <path d="M-27.5 -24C-29.5 -17 -25 -12 -19 -13C-18 -17 -20 -21 -22 -22ZM27.5 -24C29.5 -17 25 -12 19 -13C18 -17 20 -21 22 -22Z" fill="#cf8b68" />
        <path d="M-24 -18C-12 -12 12 -12 24 -18C24.5 -14 22 -11 19 -10H-19C-22 -11 -24.5 -14 -24 -18Z" fill={VIOLET[1]} />
        <path d="M24 -18C24.5 -14 22 -11 19 -10H8C15 -11 20 -14 24 -18Z" fill={VIOLET[2]} />
        <path d="M-5 -13.5H5L4 -3H-4Z" fill={VIOLET[2]} />
        <path d="M-15 -31C-12 -27.5 -6 -27.5 -2 -31M15 -31C12 -27.5 6 -27.5 2 -31" fill="none" stroke="#c98765" stroke-width="1.7" stroke-linecap="round" />
        <path d="M-9.5 -45C-10 -52 -5 -55 0 -55C5 -55 10 -52 9.5 -45C9 -39 5 -37 0 -37C-5 -37 -9 -39 -9.5 -45Z" fill="#f3bd9a" />
        <path d="M-9.7 -46C-9.5 -52 -5 -55.5 0 -55.5C5 -55.5 9.5 -52 9.7 -46C6 -50 -6 -50 -9.7 -46Z" fill={INK} />
        <path d="M-4 -55C-5 -58.5 5 -58.5 4 -55Z" fill={INK} />
        <path d="M-5 -45.5C-4 -44.6 -3 -44.6 -2 -45.5M2 -45.5C3 -44.6 4 -44.6 5 -45.5M-2 -41C-1 -40.3 1 -40.3 2 -41" fill="none" stroke={INK} stroke-width="1.3" stroke-linecap="round" />
      </>
    ),
  },
  steinway: {
    w: 60,
    h: 51,
    art: (
      <>
        <path d="M-22 -26L-14 -50C2 -47 22 -42 29 -32L25 -26Z" fill={DARK[1]} />
        <path d="M-18 -27L-11.5 -46.5C2 -44 18 -39.5 25 -32L22 -27Z" fill="#7568a2" />
        <path d="M14 -27L4 -45" stroke={GOLD[1]} stroke-width="1.6" />
        <path d="M-20 -16L-21 0H-18L-16 -16ZM21 -16L22 0H25L25 -16ZM4 -16L4 0H7L8 -16Z" fill={DARK[2]} />
        <path d="M-6 -16L-7 -3H-1L-2 -16Z" fill={DARK[1]} />
        <path d="M-8 -3H0" stroke={GOLD[1]} stroke-width="1.8" stroke-linecap="round" />
        <path d="M-29 -27H27C30 -27 30 -15 27 -15H-29Z" fill={DARK[2]} />
        <path d="M-17 -27H27C28 -27 28.7 -25.5 29 -23.5H-17Z" fill={GOLD[1]} />
        <path d="M-30 -23H-15V-18H-30Z" fill={WHITE[1]} />
        <path d="M-27.5 -23V-20M-25 -23V-20M-22.5 -23V-20M-20 -23V-20M-17.5 -23V-20" stroke={INK} stroke-width="1.3" />
        <path d="M-30 -18H-15V-15H-30Z" fill={DARK[1]} />
        <circle cx="-19.5" cy="-1" r="1.6" fill={GOLD[1]} />
        <circle cx="5.5" cy="-1" r="1.6" fill={GOLD[1]} />
        <circle cx="23.5" cy="-1" r="1.6" fill={GOLD[1]} />
      </>
    ),
  },
  libertybell: {
    w: 48,
    h: 55,
    art: (
      <>
        <path d="M-22 -54C-14 -52 14 -52 22 -54L20 -44C12 -46 -12 -46 -20 -44Z" fill="#8a5a3a" />
        <path d="M-22 -54C-14 -52 14 -52 22 -54L21.5 -51.5C13 -49.8 -13 -49.8 -21.5 -51.5Z" fill="#b57f55" />
        <path d="M-5 -46H5V-40H-5Z" fill={STEEL[2]} />
        <path d="M-10 -40H10C14 -36 12 -20 17 -12C19 -8 23 -7 23 -3H-23C-23 -7 -19 -8 -17 -12C-12 -20 -14 -36 -10 -40Z" fill={BRONZE[1]} />
        <path d="M3 -40H10C14 -36 12 -20 17 -12C19 -8 23 -7 23 -3H8C12 -16 8 -30 3 -40Z" fill={BRONZE[2]} />
        <path d="M-6 -36C-8 -28 -8 -20 -11.5 -12" fill="none" stroke={BRONZE[0]} stroke-width="2.8" stroke-linecap="round" />
        <path d="M-12.5 -31.5H12.5M-16 -13.5H16" stroke="#7a4527" stroke-width="1.3" />
        <circle cy="-2.5" r="4" fill={DARK[2]} />
        <path d="M-24 -6H24V-3C24 -2 -24 -2 -24 -3Z" fill="#a86a3c" />
        <path d="M2 -2.2L4 -9L1.5 -13L4.5 -19L2.5 -24" fill="none" stroke={INK} stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
      </>
    ),
  },
  perseverance: {
    w: 62,
    h: 53,
    art: (
      <>
        <path d="M17 -27L28 -34L31 -25L21 -19Z" fill={DARK[1]} />
        <path d="M20 -28.5L23.5 -20.5M23.5 -31L27 -22.5" stroke={DARK[0]} stroke-width="1.3" />
        <path d="M-9 -25V-43" stroke={STEEL[2]} stroke-width="3.4" />
        <path d="M-19 -53H-1V-43H-19Z" fill={WHITE[1]} />
        <path d="M-5 -53H-1V-43H-5Z" fill={WHITE[2]} />
        <circle cx="-12.5" cy="-48" r="3.6" fill={INK} />
        <circle cx="-13.5" cy="-49" r="1.2" fill="#9cc4ff" />
        <path d="M-20 -27H20V-15H-20Z" fill={WHITE[1]} />
        <path d="M10 -27H20V-15H4C8 -18 10 -22 10 -27Z" fill={WHITE[2]} />
        <path d="M-20 -27H20L17 -30H-17Z" fill={STEEL[1]} />
        <path d="M-14 -23.5H-4V-18.5H-14Z" fill={GOLD[1]} />
        <circle cx="3" cy="-21" r="2" fill={RED[1]} />
        <path d="M-20 -23L-28 -29L-29 -18" fill="none" stroke={STEEL[2]} stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round" />
        <path d="M-31 -19H-27V-13H-31Z" fill={DARK[1]} />
        <path d="M-20 -7L-8 -16L2 -7M-8 -16L14 -16L20 -7" fill="none" stroke={STEEL[2]} stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round" />
        {[-20, 1, 21].map((x) => (
          <g key={x}>
            <circle cx={x} cy="-7" r="7" fill={DARK[2]} />
            <circle cx={x} cy="-7" r="4" fill={STEEL[1]} />
            <path d={`M${x - 4} -7H${x + 4}M${x} -11V-3`} stroke={DARK[2]} stroke-width="1.1" />
          </g>
        ))}
      </>
    ),
  },
  delorean: {
    w: 62,
    h: 46,
    art: (
      <>
        {[1, -1].map((side) => (
          <g key={side} transform={`scale(${side} 1)`}>
            <path d="M14 -9H21.5V-1.5C21.5 -.5 21 0 20 0H15.5C14.5 0 14 -.5 14 -1.5Z" fill={INK} />
            <path d="M3 -30.5L17 -45.5L31 -36.5L29.5 -33L17.5 -40.5L7 -28.5Z" fill={STEEL[2]} />
            <path d="M3 -30.5L17 -45.5L31 -36.5L30.3 -34.8L17.2 -43L5 -29.5Z" fill={side > 0 ? STEEL[1] : STEEL[0]} />
            <path d="M19.5 -39.3L28 -34L25 -29.5L18 -34.5Z" fill={INK} />
          </g>
        ))}
        <path d="M-16.5 -18.5L-10.5 -29H10.5L16.5 -18.5Z" fill={INK} />
        <path d="M-12.5 -20L-8.5 -27.5H-3L-7 -20Z" fill="#6f86c9" />
        <path d="M-11 -30.5H11L10.5 -28.5H-10.5Z" fill={STEEL[1]} />
        <path d="M-17 -19H17L23.5 -14.5H-23.5Z" fill={STEEL[0]} />
        <path d="M-6 -19H6L8 -14.5H-8Z" fill={STEEL[1]} />
        <path d="M-24 -14.5H24C25 -14.5 25 -5 24 -5H-24C-25 -5 -25 -14.5 -24 -14.5Z" fill={STEEL[1]} />
        <path d="M-24.6 -8H24.6C24.6 -6 24.4 -5 24 -5H-24C-24.4 -5 -24.6 -6 -24.6 -8Z" fill={DARK[1]} />
        <path d="M-9.5 -13.3H9.5V-9.3H-9.5Z" fill={INK} />
        <path d="M-3 -11.3H3" stroke={STEEL[0]} stroke-width="1.5" />
        <path d="M-22.5 -13.3H-17.5V-9.3H-22.5ZM-16.3 -13.3H-11.3V-9.3H-16.3ZM11.3 -13.3H16.3V-9.3H11.3ZM17.5 -13.3H22.5V-9.3H17.5Z" fill={GOLD[0]} />
      </>
    ),
  },
  // ---------------------------------------------------------------- huge
  hubble: {
    w: 63,
    h: 54,
    art: (
      <g transform="translate(3.8 -24.4) rotate(-18)">
        <path d="M-2 -25H18V-10H-2Z" fill={GOLD[1]} />
        <path d="M-2 10H18V25H-2Z" fill={GOLD[2]} />
        <path d="M4.5 -25V-10M11 -25V-10M-2 -17.5H18M4.5 10V25M11 10V25M-2 17.5H18" stroke="#8d5a17" stroke-width="1" />
        <path d="M8 -12V12" stroke={STEEL[2]} stroke-width="3" />
        <path d="M-22 -7.5H8V7.5H-22Z" fill={STEEL[1]} />
        <path d="M-22 1.5H8V7.5H-22Z" fill={STEEL[2]} />
        <path d="M-22 -7.5H8V-4H-22Z" fill={STEEL[0]} />
        <path d="M8 -10H25C28 -10 28 10 25 10H8Z" fill={STEEL[1]} />
        <path d="M8 2.5H26.9C26.6 7 26 10 25 10H8Z" fill={STEEL[2]} />
        <path d="M8 -10H25C25.9 -10 26.5 -8 26.8 -6H8Z" fill={STEEL[0]} />
        <path d="M-15 -7.5V7.5M-7 -7.5V7.5M15 -10V10M20 -10V10" stroke="#7a72a3" stroke-width="1.1" />
        <ellipse cx="-22" rx="3" ry="7.5" fill={INK} />
        <path d="M-22.5 -7.5L-31 -15L-33 -12L-25 -5Z" fill={STEEL[1]} />
      </g>
    ),
  },
  bigben: {
    w: 52,
    h: 54,
    art: (
      <>
        <path d="M-4 -54H4C6 -54 7 -48 5 -46H-5C-7 -48 -6 -54 -4 -54Z" fill={GOLD[2]} />
        <path d="M-11 -46H11C16 -42 14 -24 18 -14C20 -9 25 -8 25 -4H-25C-25 -8 -20 -9 -18 -14C-14 -24 -16 -42 -11 -46Z" fill={GOLD[1]} />
        <path d="M4 -46H11C16 -42 14 -24 18 -14C20 -9 25 -8 25 -4H9C14 -18 10 -34 4 -46Z" fill={GOLD[2]} />
        <path d="M-8.5 -42C-10.5 -34 -10 -28 -12 -21" fill="none" stroke={GOLD[0]} stroke-width="2.6" stroke-linecap="round" />
        <circle cy="-3.5" r="4" fill={DARK[2]} />
        <path d="M-26 -7H26V-4C26 -3 -26 -3 -26 -4Z" fill="#a96a14" />
        <circle cy="-24" r="10.5" fill={INK} />
        <circle cy="-24" r="9" fill={WHITE[1]} />
        <path d="M0 -31.5V-30M7.5 -24H6M0 -16.5V-18M-7.5 -24H-6" stroke={INK} stroke-width="1.3" />
        <path d="M0 -24V-29.5M0 -24L4 -21.5" stroke={INK} stroke-width="1.8" stroke-linecap="round" />
      </>
    ),
  },
  cloud: {
    w: 64,
    h: 38,
    art: (
      <>
        <path d="M-20 0C-28 0 -32 -5 -32 -11C-32 -17 -27 -21 -22 -21C-22 -29 -15 -34 -8 -33C-4 -39 8 -40 13 -31C21 -33 27 -27 26 -20C31 -18 33 -14 32 -9C31 -3 27 0 21 0Z" fill="#f2effc" />
        <path d="M-20 0C-28 0 -32 -5 -32 -11C-24 -5 -16 -10 -12 -14C-6 -5 6 -6 11 -13C16 -8 25 -11 26 -20C31 -18 33 -14 32 -9C31 -3 27 0 21 0Z" fill="#c9bdea" />
        <path d="M-17 -23C-16 -27 -12 -29 -8 -28.5M-3 -32C0 -35 5 -35.5 8.5 -32.5" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" />
      </>
    ),
  },
  pool: {
    w: 68,
    h: 35,
    art: (
      <g transform="translate(-9.9 -34)">
        <polygon points={`${iso(0, 2.4, 0, 9.9)} ${iso(4.4, 2.4, 0, 9.9)} ${iso(4.4, 2.4, -4, 9.9)} ${iso(0, 2.4, -4, 9.9)}`} fill={STEEL[1]} />
        <polygon points={`${iso(4.4, 2.4, 0, 9.9)} ${iso(4.4, 0, 0, 9.9)} ${iso(4.4, 0, -4, 9.9)} ${iso(4.4, 2.4, -4, 9.9)}`} fill={STEEL[2]} />
        <polygon points={`${iso(0, 0, 0, 9.9)} ${iso(4.4, 0, 0, 9.9)} ${iso(4.4, 2.4, 0, 9.9)} ${iso(0, 2.4, 0, 9.9)}`} fill={WHITE[1]} />
        <polygon points={`${iso(0.3, 0.3, 0, 9.9)} ${iso(4.1, 0.3, 0, 9.9)} ${iso(4.1, 2.1, 0, 9.9)} ${iso(0.3, 2.1, 0, 9.9)}`} fill={BLUE[2]} />
        <polygon points={`${iso(0.52, 0.52, 0, 9.9)} ${iso(4.1, 0.52, 0, 9.9)} ${iso(4.1, 2.1, 0, 9.9)} ${iso(0.52, 2.1, 0, 9.9)}`} fill="#58b4f5" />
        {[0.92, 1.31, 1.7].map((v, i) => (
          <g key={v}>
            <path d={`M${iso(0.52, v, 0, 9.9)}L${iso(4.1, v, 0, 9.9)}`} stroke="#fff" stroke-width="1.5" />
            <path d={`M${iso(0.52, v, 0, 9.9)}L${iso(4.1, v, 0, 9.9)}`} stroke={i === 1 ? GOLD[1] : RED[1]} stroke-width="1.5" stroke-dasharray="3 3" />
          </g>
        ))}
        {[0.72, 1.11, 1.5, 1.9].map((v) => {
          const [x, y] = iso(0.14, v, 0, 9.9).split(',').map(Number)
          return <path key={v} d={`M${x - 1.6} ${y - 0.7}l3.2 1.5v-4l-3.2 -1.5z`} fill={VIOLET[1]} />
        })}
      </g>
    ),
  },
  eiffel: {
    w: 36,
    h: 63,
    art: (
      <>
        <path d="M-.9 -63H.9L1.4 -55H-1.4Z" fill="#a97457" />
        <path d="M-2.2 -55H2.2C2.8 -42 4 -33 6.5 -26H-6.5C-4 -33 -2.8 -42 -2.2 -55Z" fill="#c08a69" />
        <path d="M.3 -55H2.2C2.8 -42 4 -33 6.5 -26H1.5C1 -36 .6 -45 .3 -55Z" fill="#93603f" />
        <path d="M-7 -23H7C8.5 -19 9.5 -17 11 -14H3.5C3 -18 -3 -18 -3.5 -14H-11C-9.5 -17 -8.5 -19 -7 -23Z" fill="#c08a69" />
        <path d="M1 -23H7C8.5 -19 9.5 -17 11 -14H3.5C3.4 -15.5 2.5 -17 1 -17.2Z" fill="#93603f" />
        <path d="M-12.5 -11H12.5C14 -7 16 -3.5 18 0H9.5C8.5 -9.5 -8.5 -9.5 -9.5 0H-18C-16 -3.5 -14 -7 -12.5 -11Z" fill="#c08a69" />
        <path d="M2 -11H12.5C14 -7 16 -3.5 18 0H9.5C9 -4.7 6 -7.1 2 -7.2Z" fill="#93603f" />
        <path d="M-8 -26H8V-23H-8ZM-13 -14H13V-11H-13ZM-3 -56.5H3V-54H-3Z" fill="#7a4c33" />
        <path d="M-3 -46L2.5 -40L-4 -34L4 -29M3 -46L-2.5 -40L4 -34L-4 -29" fill="none" stroke="#7a4c33" stroke-width=".9" />
        <path d="M-15.5 -5L-10 -8M-17 -2L-10.5 -3.5M15.5 -5L10 -8M17 -2L10.5 -3.5M-9.5 -17L-5 -20M9.5 -17L5 -20" stroke="#7a4c33" stroke-width=".9" />
      </>
    ),
  },
}

/** One of them on its own, as an icon. */
export function ThingIcon({ id, size = 40, class: cls }: { id: string; size?: number; class?: string }) {
  const t = ART[id]
  if (!t) return null
  const box = Math.max(t.w, t.h) + 4
  return (
    <svg class={cls} width={size} height={size} viewBox={`${-box / 2} ${-t.h / 2 - box / 2} ${box} ${box}`} aria-hidden="true">
      {t.art}
    </svg>
  )
}
