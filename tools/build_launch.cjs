/*
 * What an iPhone shows while it opens the installed app, before the page is there: public/icons/launch/, the ground of the
 * opening (.splash-ground in app.css), one picture for each size of screen. Without its own, a phone opens in white.
 *
 *   node tools/build_launch.cjs        # needs Playwright; run it again when that ground changes
 *
 * They hang from index.html, which this checks. A new iPhone with another size needs a line here and another there.
 */
const fs = require('fs')
const path = require('path')
const { chromium } = require('playwright')

const ROOT = path.join(__dirname, '..')
const OUT = path.join(ROOT, 'public/icons/launch')
/** The iPhones that can open the app (iOS 17.5 or later): width, height and pixels per point. */
const SCREENS = [
  [375, 667, 2], // SE
  [414, 896, 2], // XR, 11
  [375, 812, 3], // XS, 11 Pro, 12 and 13 mini
  [414, 896, 3], // XS Max, 11 Pro Max
  [390, 844, 3], // 12, 13, 14, 16e
  [428, 926, 3], // 12 and 13 Pro Max, 14 Plus
  [393, 852, 3], // 14 Pro, 15, 16
  [430, 932, 3], // 14 and 15 Pro Max, 15 and 16 Plus
  [402, 874, 3], // 16 Pro, 17, 17 Pro
  [420, 912, 3], // Air
  [440, 956, 3], // 16 and 17 Pro Max
]
const link = ([w, h, k]) =>
  `<link rel="apple-touch-startup-image" media="(device-width: ${w}px) and (device-height: ${h}px) and (-webkit-device-pixel-ratio: ${k})" href="icons/launch/${w * k}x${h * k}.jpg" />`

;(async () => {
  const ground = fs.readFileSync(path.join(ROOT, 'src/styles/app.css'), 'utf8').match(/\.splash-ground \{[^}]*background:([^;]*);/)[1]
  const page = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8')
  fs.mkdirSync(OUT, { recursive: true })
  const browser = await chromium.launch()
  for (const s of SCREENS) {
    const [width, height, deviceScaleFactor] = s
    const tab = await browser.newPage({ viewport: { width, height }, deviceScaleFactor })
    await tab.setContent(`<body style="margin:0;overflow:hidden"><div style="position:absolute;inset:-24px;background:${ground}">`)
    await tab.screenshot({ path: path.join(OUT, `${width * deviceScaleFactor}x${height * deviceScaleFactor}.jpg`), type: 'jpeg', quality: 86 })
    await tab.close()
    if (!page.includes(link(s))) console.log('missing in index.html:', link(s))
  }
  await browser.close()
})()
