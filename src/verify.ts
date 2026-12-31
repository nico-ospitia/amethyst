import { door, RpcError } from './lib/supabase'

/*
 * verify.html: where the link of the email goes, to say that it's theirs. It opens in whatever browser the phone has, not in
 * the app, so it's a page of its own. It asks the server by itself once it's open: only looking at the link does nothing.
 */

/** After the language: #es.TOKEN */
const token = location.hash.replace(/^#[a-z]+\./, '')

function show(now: 'wait' | 'done' | 'bad' | 'away') {
  for (const el of document.querySelectorAll<HTMLElement>('[data-when]')) el.hidden = el.dataset.when !== now
}

async function verify() {
  show('wait')
  try {
    const { username } = await door<{ username: string }>({ do: 'verify', token })
    document.querySelector('[data-who]')!.textContent = `@${username}`
    show('done')
  } catch (e) {
    show(e instanceof RpcError && e.code === 'bad_link' ? 'bad' : 'away')
  }
}

document.querySelector('.go')!.addEventListener('click', () => void verify())
void verify()
