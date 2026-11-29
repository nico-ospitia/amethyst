import { render } from 'preact'
import { App } from './app'
import { loadLibrary } from './lib/exercises'
import { loadAll } from './lib/state'
import './styles/fonts.css'
import './styles/app.css'

render(<App />, document.getElementById('app')!)
void Promise.all([loadAll(), loadLibrary()])
