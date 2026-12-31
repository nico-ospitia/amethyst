import { signal } from '@preact/signals'

/** The browser's offer to install the app: it comes by itself, once, and is kept until somebody takes it. iPhones don't make one. */
type Offer = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> }
export const offer = signal<Offer | null>(null)
if (typeof window !== 'undefined')
  addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault()
    offer.value = e as Offer
  })

/** Opens the browser's own dialog. */
export async function install(): Promise<void> {
  const now = offer.peek()
  await now?.prompt()
  offer.value = null
}
