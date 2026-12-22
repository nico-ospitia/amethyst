/** What the app is running on, for what an iPhone does its own way. */
export const onIPhone = (): boolean => /iPhone|iPad|iPod/.test(navigator.userAgent)

/** Opened from the home screen, as an app. */
export const isInstalled = (): boolean =>
  matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true
