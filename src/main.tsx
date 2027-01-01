import './lib/google'
import { render } from 'preact'
import { App } from './app'
import { loadLibrary } from './lib/exercises'
import { startCloud } from './lib/cloud'
import { startEnter } from './lib/enter'
import { startFriends } from './lib/friends'
import { loadAll } from './lib/state'
import './styles/fonts.css'
import './styles/app.css'

// Safari on iPhone only styles what's pressed (:active) on pages that listen to touches
document.addEventListener('touchstart', () => {}, { passive: true })

render(<App />, document.getElementById('app')!)
void Promise.all([loadAll().then(() => Promise.all([startCloud(), startFriends()])).then(startEnter), loadLibrary()])
// photos were re-encoded at full resolution: drop the cache of the old, blurrier ones
if ('caches' in globalThis) void caches.delete('exercise-photos').catch(() => {})
