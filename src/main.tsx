import { render } from 'preact'
import { App } from './app'
import { loadLibrary } from './lib/exercises'
import { startCloud } from './lib/cloud'
import { loadAll } from './lib/state'
import './styles/fonts.css'
import './styles/app.css'

render(<App />, document.getElementById('app')!)
void Promise.all([loadAll().then(startCloud), loadLibrary()])
// photos were re-encoded at full resolution: drop the cache of the old, blurrier ones
if ('caches' in globalThis) void caches.delete('exercise-photos').catch(() => {})
